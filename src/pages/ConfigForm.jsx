import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  saveProgramWithGas, verifySheetApi, testWebhookDirectApi,
  checkGasVersionApi, GAS_REQUIRED_VERSION,
} from '../services/api';
import {
  PROGRAM_CATEGORIES, buildPreviewMessage, formatDateLabel, setSheetUrlGid,
} from '../utils/programHelpers';
import {
  ArrowLeft, Save, RefreshCw, CheckCircle2, AlertCircle, FileSpreadsheet,
  BellRing, FolderPlus, MessageSquare, Link2, Wifi, Copy, Layers, Server,
} from 'lucide-react';

function getGasUrlError(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return ''; // 비워두면 기본 공용 GAS 사용
  if (!url.includes('script.google.com')) {
    return '올바른 GAS 웹 앱 URL(https://script.google.com/macros/s/.../exec)을 입력해주세요.';
  }
  if (!url.endsWith('/exec')) {
    return 'GAS 웹 앱 URL은 반드시 /exec 로 끝나야 합니다. (배포 관리에서 웹 앱 URL을 복사해주세요)';
  }
  return '';
}

function getSheetUrlError(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return '구글 폼 응답 스프레드시트 URL을 입력해주세요.';
  if (url.includes('script.google.com')) {
    return 'GAS 배포 URL은 위 [2. 개별 GAS 백엔드 연동] 칸에 입력하고, 이 칸에는 설문 응답이 저장되는 구글 스프레드시트 URL(https://docs.google.com/spreadsheets/d/...)을 입력해주세요.';
  }
  if (url.includes('docs.google.com/forms') || url.includes('forms.gle')) {
    return '구글 설문지 주소가 입력되었습니다. 설문지 [응답] 탭 → [Sheets에서 보기]로 열린 스프레드시트 주소(https://docs.google.com/spreadsheets/d/...)를 입력해주세요.';
  }
  if (!url.includes('docs.google.com/spreadsheets')) {
    return '올바른 구글 스프레드시트 URL(https://docs.google.com/spreadsheets/d/...)을 입력해주세요.';
  }
  return '';
}

export default function ConfigForm() {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState(null);
  const [saving, setSaving] = useState(false);

  const [checkingGas, setCheckingGas] = useState(false);
  const [gasCheckInfo, setGasCheckInfo] = useState(null);

  const [verifying, setVerifying] = useState(false);
  const [sheetInfo, setSheetInfo] = useState(null);
  const [testingWebhook, setTestingWebhook] = useState(false);

  const [message, setMessage] = useState({ type: '', text: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const toastTimer = useRef(null);

  const existingConfig = location.state?.config || null;
  const returnTo = location.state?.returnTo || '/dashboard';

  const [currentConfig, setCurrentConfig] = useState(() => {
    if (existingConfig) {
      return {
        configId: existingConfig.configId || '',
        name: existingConfig.name || '',
        category: existingConfig.category || '프로그램',
        manager: existingConfig.manager || '',
        capacity: existingConfig.capacity ? String(existingConfig.capacity) : '',
        description: existingConfig.description || '',
        gasUrl: existingConfig.gasUrl || '',
        formUrl: existingConfig.formUrl || '',
        sheetUrl: existingConfig.sheetUrl || '',
        chatWebhook: existingConfig.chatWebhook || '',
        startDate: formatDateLabel(existingConfig.startDate) || '',
        endDate: formatDateLabel(existingConfig.endDate) || '',
        weekdaysOnly: Boolean(existingConfig.weekdaysOnly),
        isActive: existingConfig.isActive !== false,
        customMessage: existingConfig.customMessage || '',
        initialMode: 'new_only',
      };
    }
    return {
      configId: '',
      name: '',
      category: '교육',
      manager: '',
      capacity: '',
      description: '',
      gasUrl: '',
      formUrl: '',
      sheetUrl: '',
      chatWebhook: '',
      startDate: '',
      endDate: '',
      weekdaysOnly: false,
      isActive: true,
      customMessage: '',
      initialMode: 'new_only',
    };
  });

  useEffect(() => {
    const userData = localStorage.getItem('goodalarm_user');
    if (!userData) {
      navigate('/');
      return;
    }
    const parsed = JSON.parse(userData);
    setUser(parsed);
    if (!existingConfig) {
      setCurrentConfig((prev) => ({
        ...prev,
        manager: prev.manager || `${parsed.team} ${parsed.name}`,
      }));
    }
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, [navigate, existingConfig]);

  const showMessage = (type, text) => {
    setMessage({ type, text });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setMessage({ type: '', text: '' }), 6000);
  };

  const handleConfigChange = (e) => {
    const { name, value, type, checked } = e.target;
    if (name === 'capacity' && value !== '' && !/^\d*$/.test(value)) return;
    if (name === 'gasUrl') {
      setGasCheckInfo(null);
      setSheetInfo(null);
    }
    if (name === 'sheetUrl') setSheetInfo(null);
    setCurrentConfig((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    }
    if (submitError) setSubmitError('');
  };

  const handleCheckProgramGas = async () => {
    const gasErr = getGasUrlError(currentConfig.gasUrl);
    if (gasErr) {
      setFieldErrors((prev) => ({ ...prev, gasUrl: gasErr }));
      showMessage('error', gasErr);
      return;
    }
    setCheckingGas(true);
    setGasCheckInfo(null);
    setFieldErrors((prev) => ({ ...prev, gasUrl: '' }));
    const targetGas = currentConfig.gasUrl.trim();
    try {
      const res = await checkGasVersionApi(targetGas);
      if (res?.success && res?.version) {
        const verStr = `v${(res.version / 10).toFixed(1)}`;
        const isLatest = res.version >= GAS_REQUIRED_VERSION;
        const info = {
          success: true,
          version: res.version,
          serviceEmail: res.serviceEmail || '',
          message: isLatest
            ? `GAS 연결 정상! (${targetGas ? '개별 독립 GAS' : '기본 공용 GAS'} · Backend ${verStr})`
            : `GAS 연결됨 (${verStr} · 최신 v${(GAS_REQUIRED_VERSION / 10).toFixed(1)} 권장)`,
        };
        setGasCheckInfo(info);
        showMessage('success', info.message);
      } else {
        const errMsg = res?.message || 'GAS 연결을 확인할 수 없습니다. 배포 설정(실행 주체: 나 / 액세스: 모든 사용자)을 확인해주세요.';
        setGasCheckInfo({ success: false, message: errMsg });
        showMessage('error', errMsg);
      }
    } catch {
      const errMsg = 'GAS 서버 통신 오류가 발생했습니다.';
      setGasCheckInfo({ success: false, message: errMsg });
      showMessage('error', errMsg);
    } finally {
      setCheckingGas(false);
    }
  };

  const runVerifySheet = async (targetUrl) => {
    const gasErr = getGasUrlError(currentConfig.gasUrl);
    if (gasErr) {
      setFieldErrors((prev) => ({ ...prev, gasUrl: gasErr }));
      showMessage('error', gasErr);
      return;
    }
    const sheetErr = getSheetUrlError(targetUrl);
    if (sheetErr) {
      setFieldErrors((prev) => ({ ...prev, sheetUrl: sheetErr }));
      setSubmitError(sheetErr);
      showMessage('error', sheetErr);
      return;
    }
    setVerifying(true);
    setFieldErrors((prev) => ({ ...prev, sheetUrl: '' }));
    const targetGas = currentConfig.gasUrl.trim();
    try {
      const res = await verifySheetApi(targetUrl.trim(), targetGas);
      if (res?.success) {
        setSheetInfo(res);
        showMessage('success', res.message);
      } else if (res?.isLegacyGas || res?.message?.includes('알 수 없는 액션')) {
        const notice = '연결된 GAS 백엔드가 구버전이어서 [시트 연결 확인] 미리보기를 지원하지 않습니다. 위 [2. 개별 GAS 백엔드 연동]에 최신 Code.gs(v6.3) 배포 URL을 입력하거나, 바로 하단 저장 버튼을 눌러 등록하세요.';
        setSheetInfo({ success: false, legacyNotice: true, message: notice });
        showMessage('error', '연결된 GAS가 구버전입니다. 개별 GAS URL에 최신 배포 URL을 입력해주세요.');
      } else {
        const errMsg = res?.message || '스프레드시트에 접근할 수 없습니다.';
        setSheetInfo({ success: false, message: errMsg });
        showMessage('error', errMsg);
      }
    } catch {
      showMessage('error', '스프레드시트 연결 확인 중 오류가 발생했습니다.');
    } finally {
      setVerifying(false);
    }
  };

  const handleSelectSheetTab = async (gid) => {
    const updatedUrl = setSheetUrlGid(currentConfig.sheetUrl, gid);
    setCurrentConfig((prev) => ({ ...prev, sheetUrl: updatedUrl }));
    await runVerifySheet(updatedUrl);
  };

  const handleTestWebhookDirect = async () => {
    const gasErr = getGasUrlError(currentConfig.gasUrl);
    if (gasErr) {
      setFieldErrors((prev) => ({ ...prev, gasUrl: gasErr }));
      showMessage('error', gasErr);
      return;
    }
    const webhook = currentConfig.chatWebhook.trim();
    if (!webhook || !webhook.startsWith('https://')) {
      const errMsg = '올바른 구글 챗 웹훅 URL(https://chat.googleapis.com/...)을 먼저 입력해주세요.';
      setFieldErrors((prev) => ({ ...prev, chatWebhook: errMsg }));
      showMessage('error', errMsg);
      return;
    }
    setTestingWebhook(true);
    try {
      const res = await testWebhookDirectApi({
        chatWebhook: webhook,
        name: currentConfig.name.trim() || '새 프로그램',
        category: currentConfig.category,
        manager: currentConfig.manager.trim(),
      }, currentConfig.gasUrl.trim());
      if (res?.isLegacyGas) {
        showMessage('error', '저장 전 사전 웹훅 테스트는 최신 GAS(v6.3) 배포 후 사용할 수 있습니다.');
      } else {
        showMessage(res?.success ? 'success' : 'error', res?.message || '웹훅 테스트 실패');
      }
    } catch {
      showMessage('error', '웹훅 테스트 중 통신 오류가 발생했습니다.');
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleCopyText = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      showMessage('success', `${label} 복사되었습니다.`);
    } catch {
      showMessage('error', '복사에 실패했습니다.');
    }
  };

  const validateAll = () => {
    const errors = {};
    if (!currentConfig.name.trim()) {
      errors.name = '프로그램 / 교육 / 행사명을 입력해주세요.';
    }
    const gasErr = getGasUrlError(currentConfig.gasUrl);
    if (gasErr) {
      errors.gasUrl = gasErr;
    }
    if (currentConfig.formUrl.trim() && !/^https?:\/\//i.test(currentConfig.formUrl.trim())) {
      errors.formUrl = '구글 설문지 링크는 https:// 로 시작하는 전체 URL을 입력해주세요.';
    }
    const sheetErr = getSheetUrlError(currentConfig.sheetUrl);
    if (sheetErr) {
      errors.sheetUrl = sheetErr;
    }
    const webhook = currentConfig.chatWebhook.trim();
    if (!webhook) {
      errors.chatWebhook = '구글 챗 웹훅(Webhook) URL을 입력해주세요.';
    } else if (!webhook.startsWith('https://')) {
      errors.chatWebhook = '올바른 구글 챗 웹훅 URL(https://chat.googleapis.com/...)을 입력해주세요.';
    }
    if (currentConfig.startDate && currentConfig.endDate && currentConfig.startDate > currentConfig.endDate) {
      errors.endDate = '종료일은 시작일보다 빠를 수 없습니다.';
    }
    return errors;
  };

  const saveConfig = async (e) => {
    e.preventDefault();
    if (!user) return;

    const errors = validateAll();
    const errorKeys = Object.keys(errors);
    if (errorKeys.length > 0) {
      setFieldErrors(errors);
      const firstKey = errorKeys[0];
      const firstErr = errors[firstKey];
      setSubmitError(firstErr);
      showMessage('error', firstErr);

      const el = document.getElementById(firstKey);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
      }
      return;
    }

    setFieldErrors({});
    setSubmitError('');

    const payload = {
      ...currentConfig,
      name: currentConfig.name.trim(),
      manager: currentConfig.manager.trim(),
      description: currentConfig.description.trim(),
      gasUrl: currentConfig.gasUrl.trim(),
      formUrl: currentConfig.formUrl.trim(),
      sheetUrl: currentConfig.sheetUrl.trim(),
      chatWebhook: currentConfig.chatWebhook.trim(),
      customMessage: currentConfig.customMessage.trim(),
      capacity: currentConfig.capacity ? parseInt(currentConfig.capacity, 10) : 0,
    };

    setSaving(true);
    try {
      const res = await saveProgramWithGas(user.userId, payload, existingConfig);
      if (res && res.success) {
        navigate(returnTo, {
          state: { toast: { type: 'success', text: res.message || '저장되었습니다.' } },
        });
      } else {
        const msg = res?.message || '저장에 실패했습니다. 개별 GAS URL과 시트 권한을 확인해주세요.';
        setSubmitError(msg);
        showMessage('error', msg);
      }
    } catch {
      const msg = '서버 통신 오류가 발생했습니다. 잠시 후 다시 시도해주세요.';
      setSubmitError(msg);
      showMessage('error', msg);
    } finally {
      setSaving(false);
    }
  };

  if (!user) return null;

  const previewText = buildPreviewMessage(
    {
      ...currentConfig,
      capacity: currentConfig.capacity ? parseInt(currentConfig.capacity, 10) : 0,
      applicantCount: sheetInfo?.success ? (sheetInfo.applicantCount || 0) + 1 : 1,
    },
    sheetInfo?.headers || []
  );

  return (
    <>
      {message.text && (
        <div className={`toast-banner ${message.type === 'error' ? 'toast-error' : 'toast-success'}`}>
          {message.text}
        </div>
      )}

      <div className="container-narrow animate-fade-in">
        <button onClick={() => navigate(returnTo)} className="btn btn-secondary btn-sm" style={{ marginBottom: '1.15rem' }}>
          <ArrowLeft size={16} /> 돌아가기
        </button>

        <section className="glass-panel">
          <div style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: '1rem', marginBottom: '1.35rem' }}>
            <h1 style={{ fontSize: '1.45rem', color: 'var(--primary)', marginBottom: '0.25rem' }}>
              {currentConfig.configId ? '프로그램 · 교육 설정 수정' : '새 프로그램 · 교육 만들기'}
            </h1>
            <p style={{ fontSize: '0.88rem', margin: 0 }}>
              교육·프로그램·행사별로 <strong>개별 GAS 배포 URL</strong>, <strong>응답 스프레드시트 URL</strong>, <strong>구글 챗 웹훅</strong>을 독립적으로 설정하고 관리합니다.
            </p>
          </div>

          <form onSubmit={saveConfig} noValidate style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}>
            {/* ── 섹션 1: 기본 정보 ── */}
            <div className="form-section">
              <div className="form-section-title">
                <FolderPlus size={18} /> 1. 기본 정보
              </div>

              <div className="input-group">
                <label>분류 <span style={{ color: '#DC2626' }}>*</span></label>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {PROGRAM_CATEGORIES.map((cat) => {
                    const selected = currentConfig.category === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setCurrentConfig((prev) => ({ ...prev, category: cat.id }))}
                        className="filter-chip"
                        style={selected ? {
                          background: cat.bg,
                          color: cat.color,
                          borderColor: cat.color,
                          boxShadow: `0 0 0 2px ${cat.border}`,
                        } : undefined}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="input-group">
                <label htmlFor="name">프로그램 / 교육 / 행사명 <span style={{ color: '#DC2626' }}>*</span></label>
                <input
                  type="text"
                  id="name"
                  name="name"
                  className={`input-field ${fieldErrors.name ? 'input-error' : ''}`}
                  placeholder="예: 2027년 사업설명회"
                  value={currentConfig.name}
                  onChange={handleConfigChange}
                />
                {fieldErrors.name && (
                  <div className="field-error-text"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: '2px' }} /> {fieldErrors.name}</div>
                )}
              </div>

              <div className="form-grid-2">
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="manager">담당자</label>
                  <input
                    type="text"
                    id="manager"
                    name="manager"
                    className="input-field"
                    placeholder="예: 전략기획팀 김용필"
                    value={currentConfig.manager}
                    onChange={handleConfigChange}
                  />
                </div>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="capacity">모집 정원 (명 · 비워두면 무제한)</label>
                  <input
                    type="text"
                    id="capacity"
                    name="capacity"
                    inputMode="numeric"
                    className="input-field"
                    placeholder="예: 70"
                    value={currentConfig.capacity}
                    onChange={handleConfigChange}
                  />
                </div>
              </div>

              <div className="input-group" style={{ marginTop: '1.1rem', marginBottom: 0 }}>
                <label htmlFor="description">프로그램 설명 / 장소 / 메모 (선택)</label>
                <textarea
                  id="description"
                  name="description"
                  className="input-field"
                  placeholder="교육 일시, 장소, 대상자 등 내부 관리용 메모를 입력하세요."
                  value={currentConfig.description}
                  onChange={handleConfigChange}
                />
              </div>
            </div>

            {/* ── 섹션 2: 개별 GAS 백엔드 연동 ── */}
            <div className="form-section" style={{ borderColor: '#C7D2FE', background: 'rgba(238,242,255,0.45)' }}>
              <div className="form-section-title">
                <Server size={18} /> 2. 개별 GAS 웹 앱 URL 설정 (프로그램별 독립 실행)
              </div>

              <div className="input-group" style={{ marginBottom: 0 }}>
                <label htmlFor="gasUrl">
                  이 프로그램 전용 GAS 배포 URL <span style={{ fontWeight: 500, color: 'var(--text-muted)' }}>(권장 · 비워두면 기본 서버 사용)</span>
                </label>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    id="gasUrl"
                    name="gasUrl"
                    className={`input-field ${fieldErrors.gasUrl ? 'input-error' : ''}`}
                    style={{ flex: 1, minWidth: '240px', fontSize: '0.86rem' }}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    value={currentConfig.gasUrl}
                    onChange={handleConfigChange}
                  />
                  <button
                    type="button"
                    onClick={handleCheckProgramGas}
                    disabled={checkingGas}
                    className="btn btn-secondary"
                  >
                    {checkingGas ? <><RefreshCw size={14} className="spin-icon" /> 확인 중...</> : 'GAS 연결 확인'}
                  </button>
                </div>

                {fieldErrors.gasUrl ? (
                  <div className="field-error-text"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: '2px' }} /> {fieldErrors.gasUrl}</div>
                ) : (
                  <small style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                    이 프로그램 스프레드시트에서 <strong>확장 프로그램 → Apps Script</strong>에 <code>Code.gs</code> 배포 후 발급된 <code>/exec</code> URL을 입력하세요.<br />
                    <span style={{ color: '#4338CA', fontWeight: 600 }}>
                      ★ 배포 필수 설정: [다음 사용자 인증 정보로 실행: 나] + [액세스 권한: 모든 사용자]
                    </span>
                  </small>
                )}

                {gasCheckInfo && (
                  <div style={{
                    marginTop: '0.65rem',
                    padding: '0.75rem 0.9rem',
                    borderRadius: '8px',
                    fontSize: '0.83rem',
                    background: gasCheckInfo.success ? '#ECFDF5' : '#FEF2F2',
                    border: `1px solid ${gasCheckInfo.success ? '#A7F3D0' : '#FECACA'}`,
                    color: gasCheckInfo.success ? '#065F46' : '#B91C1C',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700 }}>
                      {gasCheckInfo.success ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                      {gasCheckInfo.message}
                    </div>
                    {gasCheckInfo.serviceEmail && (
                      <div style={{ marginTop: '0.35rem', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', fontSize: '0.78rem' }}>
                        <span>실행 구글 계정: <strong>{gasCheckInfo.serviceEmail}</strong></span>
                        <button type="button" onClick={() => handleCopyText(gasCheckInfo.serviceEmail, '실행 계정이')} className="btn btn-secondary btn-sm" style={{ padding: '0.15rem 0.45rem', fontSize: '0.72rem' }}>
                          <Copy size={11} /> 복사
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* ── 섹션 3: 구글 설문 · 스프레드시트 연동 ── */}
            <div className="form-section">
              <div className="form-section-title">
                <FileSpreadsheet size={18} /> 3. 구글 설문 · 응답 스프레드시트 연동
              </div>

              <div className="input-group">
                <label htmlFor="formUrl">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Link2 size={14} /> 구글 설문지 신청 링크 (선택)
                  </span>
                </label>
                <input
                  type="text"
                  id="formUrl"
                  name="formUrl"
                  className={`input-field ${fieldErrors.formUrl ? 'input-error' : ''}`}
                  placeholder="https://docs.google.com/forms/d/... 또는 https://forms.gle/..."
                  value={currentConfig.formUrl}
                  onChange={handleConfigChange}
                />
                {fieldErrors.formUrl ? (
                  <div className="field-error-text"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: '2px' }} /> {fieldErrors.formUrl}</div>
                ) : (
                  <small style={{ color: 'var(--text-muted)' }}>등록해두면 대시보드와 개별 관리 화면에서 신청 링크를 원클릭 복사·열기할 수 있습니다.</small>
                )}
              </div>

              <div className="input-group" style={{ marginBottom: 0 }}>
                <label htmlFor="sheetUrl">구글 폼 응답 스프레드시트 URL <span style={{ color: '#DC2626' }}>*</span></label>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    id="sheetUrl"
                    name="sheetUrl"
                    className={`input-field ${fieldErrors.sheetUrl ? 'input-error' : ''}`}
                    style={{ flex: 1, minWidth: '240px' }}
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    value={currentConfig.sheetUrl}
                    onChange={handleConfigChange}
                  />
                  <button
                    type="button"
                    onClick={() => runVerifySheet(currentConfig.sheetUrl)}
                    disabled={verifying}
                    className="btn btn-secondary"
                  >
                    {verifying ? <><RefreshCw size={15} className="spin-icon" /> 확인 중...</> : '시트 연결 확인'}
                  </button>
                </div>
                {fieldErrors.sheetUrl ? (
                  <div className="field-error-text"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: '2px' }} /> {fieldErrors.sheetUrl}</div>
                ) : (
                  <small style={{ color: 'var(--text-muted)' }}>
                    구글 설문지 <strong>[응답] 탭 → [Sheets에서 보기]</strong>로 열린 <code>https://docs.google.com/spreadsheets/d/...</code> 주소를 붙여넣고 <strong>[시트 연결 확인]</strong>을 눌러주세요.
                  </small>
                )}

                {sheetInfo && (
                  <div style={{
                    marginTop: '0.75rem',
                    padding: '0.85rem 1rem',
                    borderRadius: '10px',
                    fontSize: '0.84rem',
                    background: sheetInfo.success ? '#ECFDF5' : sheetInfo.legacyNotice ? '#FFFBEB' : '#FEF2F2',
                    border: `1px solid ${sheetInfo.success ? '#A7F3D0' : sheetInfo.legacyNotice ? '#FDE68A' : '#FECACA'}`,
                    color: sheetInfo.success ? '#065F46' : sheetInfo.legacyNotice ? '#92400E' : '#B91C1C',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, marginBottom: sheetInfo.success ? '0.4rem' : 0 }}>
                      {sheetInfo.success ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                      {sheetInfo.message}
                    </div>

                    {sheetInfo.success && sheetInfo.headers?.length > 0 && (
                      <div style={{ fontSize: '0.79rem', color: '#047857', marginBottom: sheetInfo.sheets?.length > 1 ? '0.65rem' : 0 }}>
                        감지된 설문 항목: {sheetInfo.headers.filter(Boolean).join(', ')}
                      </div>
                    )}

                    {/* 시트 내 탭이 2개 이상이면 원하는 탭을 클릭하여 독립 지정 */}
                    {sheetInfo.success && sheetInfo.sheets?.length > 1 && (
                      <div style={{ paddingTop: '0.55rem', borderTop: '1px solid #A7F3D0' }}>
                        <div style={{ fontSize: '0.79rem', fontWeight: 700, marginBottom: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                          <Layers size={13} /> 모니터링할 시트 탭 선택:
                        </div>
                        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                          {sheetInfo.sheets.map((tab) => {
                            const isSelected = tab.gid === sheetInfo.selectedGid;
                            return (
                              <button
                                key={tab.gid}
                                type="button"
                                onClick={() => handleSelectSheetTab(tab.gid)}
                                disabled={verifying}
                                className={`filter-chip ${isSelected ? 'active' : ''}`}
                                style={{ fontSize: '0.76rem', padding: '0.28rem 0.7rem' }}
                              >
                                {tab.name} ({tab.applicantCount}명)
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* ── 섹션 4: 구글 챗 알람 설정 ── */}
            <div className="form-section">
              <div className="form-section-title">
                <BellRing size={18} /> 4. 구글 챗 독립 알람 설정
              </div>

              <div className="input-group">
                <label htmlFor="chatWebhook">구글 챗 웹훅(Webhook) URL <span style={{ color: '#DC2626' }}>*</span></label>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    id="chatWebhook"
                    name="chatWebhook"
                    className={`input-field ${fieldErrors.chatWebhook ? 'input-error' : ''}`}
                    style={{ flex: 1, minWidth: '240px' }}
                    placeholder="https://chat.googleapis.com/v1/spaces/..."
                    value={currentConfig.chatWebhook}
                    onChange={handleConfigChange}
                  />
                  <button
                    type="button"
                    onClick={handleTestWebhookDirect}
                    disabled={testingWebhook}
                    className="btn btn-secondary"
                  >
                    {testingWebhook ? <><RefreshCw size={14} className="spin-icon" /> 테스트 중...</> : <><Wifi size={14} /> 웹훅 테스트</>}
                  </button>
                </div>
                {fieldErrors.chatWebhook ? (
                  <div className="field-error-text"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: '2px' }} /> {fieldErrors.chatWebhook}</div>
                ) : (
                  <small style={{ color: 'var(--text-muted)' }}>이 프로그램의 신규 신청자 알림을 수신할 전용 구글 챗 스페이스 웹훅 주소입니다.</small>
                )}
              </div>

              <div className="input-group">
                <label htmlFor="customMessage">알람 안내 문구 (선택)</label>
                <input
                  type="text"
                  id="customMessage"
                  name="customMessage"
                  className="input-field"
                  placeholder="예: 신청 접수 확인 후 18시 전 접수 안내 문자 발송"
                  value={currentConfig.customMessage}
                  onChange={handleConfigChange}
                />
              </div>

              <div className="form-grid-2" style={{ marginBottom: '1rem' }}>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="startDate">모집/알람 시작일 (선택)</label>
                  <input
                    type="date"
                    id="startDate"
                    name="startDate"
                    className="input-field"
                    value={currentConfig.startDate}
                    onChange={handleConfigChange}
                  />
                </div>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="endDate">모집/알람 종료일 (선택)</label>
                  <input
                    type="date"
                    id="endDate"
                    name="endDate"
                    className={`input-field ${fieldErrors.endDate ? 'input-error' : ''}`}
                    value={currentConfig.endDate}
                    onChange={handleConfigChange}
                  />
                  {fieldErrors.endDate && (
                    <div className="field-error-text"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: '2px' }} /> {fieldErrors.endDate}</div>
                  )}
                </div>
              </div>

              {/* 신규 생성 시 기존 응답 처리 방식 */}
              {!currentConfig.configId && (
                <div className="input-group" style={{ marginBottom: '1rem' }}>
                  <label>기존 시트 응답 처리 방식</label>
                  <div className="form-grid-2">
                    <label style={{
                      display: 'flex', alignItems: 'flex-start', gap: '0.6rem', padding: '0.75rem 0.9rem',
                      borderRadius: '10px', cursor: 'pointer',
                      background: currentConfig.initialMode === 'new_only' ? '#EEF2FF' : 'rgba(255,255,255,0.7)',
                      border: `1px solid ${currentConfig.initialMode === 'new_only' ? 'var(--primary)' : 'var(--border-subtle)'}`,
                    }}>
                      <input
                        type="radio"
                        name="initialMode"
                        value="new_only"
                        checked={currentConfig.initialMode === 'new_only'}
                        onChange={handleConfigChange}
                        style={{ marginTop: '3px' }}
                      />
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>지금 이후 신규 신청자만 알림 (권장)</div>
                        <div style={{ fontSize: '0.77rem', color: 'var(--text-muted)' }}>현재 시트의 기존 행은 건너뛰고 새 접수부터 발송</div>
                      </div>
                    </label>
                    <label style={{
                      display: 'flex', alignItems: 'flex-start', gap: '0.6rem', padding: '0.75rem 0.9rem',
                      borderRadius: '10px', cursor: 'pointer',
                      background: currentConfig.initialMode === 'include_existing' ? '#EEF2FF' : 'rgba(255,255,255,0.7)',
                      border: `1px solid ${currentConfig.initialMode === 'include_existing' ? 'var(--primary)' : 'var(--border-subtle)'}`,
                    }}>
                      <input
                        type="radio"
                        name="initialMode"
                        value="include_existing"
                        checked={currentConfig.initialMode === 'include_existing'}
                        onChange={handleConfigChange}
                        style={{ marginTop: '3px' }}
                      />
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>이미 등록된 신청자도 즉시 알림</div>
                        <div style={{ fontSize: '0.77rem', color: 'var(--text-muted)' }}>생성 직후 시트에 있는 기존 신청자도 함께 발송</div>
                      </div>
                    </label>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <label style={{
                  display: 'flex', alignItems: 'flex-start', gap: '0.75rem', padding: '0.9rem 1rem',
                  background: 'rgba(255,255,255,0.7)', borderRadius: '10px', border: '1px solid var(--border-subtle)', cursor: 'pointer'
                }}>
                  <input
                    type="checkbox"
                    name="weekdaysOnly"
                    checked={currentConfig.weekdaysOnly}
                    onChange={handleConfigChange}
                    style={{ width: '18px', height: '18px', marginTop: '2px', cursor: 'pointer' }}
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.94rem', color: 'var(--text-main)' }}>평일(월~금)에만 알람 받기</div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                      주말(토·일) 접수 건은 월요일 오전 9시에 누락 없이 일괄 발송됩니다.
                    </div>
                  </div>
                </label>

                <label style={{
                  display: 'flex', alignItems: 'flex-start', gap: '0.75rem', padding: '0.9rem 1rem',
                  background: 'rgba(255,255,255,0.7)', borderRadius: '10px', border: '1px solid var(--border-subtle)', cursor: 'pointer'
                }}>
                  <input
                    type="checkbox"
                    name="isActive"
                    checked={currentConfig.isActive}
                    onChange={handleConfigChange}
                    style={{ width: '18px', height: '18px', marginTop: '2px', cursor: 'pointer' }}
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.94rem', color: 'var(--text-main)' }}>알람 즉시 활성화</div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                      체크 해제 시 프로그램은 저장되지만 알림 발송은 일시정지 상태로 유지됩니다.
                    </div>
                  </div>
                </label>
              </div>
            </div>

            {/* ── 구글 챗 메시지 미리보기 ── */}
            <div className="form-section">
              <div className="form-section-title" style={{ color: '#0F766E' }}>
                <MessageSquare size={18} /> 구글 챗 알림 미리보기
              </div>
              <div className="chat-preview">{previewText}</div>
            </div>

            {/* ── 제출 오류 배너 (버튼 바로 위 표시) ── */}
            {submitError && (
              <div className="form-error-banner" role="alert">
                <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>{submitError}</div>
              </div>
            )}

            {/* ── 하단 버튼 ── */}
            <div style={{ display: 'flex', gap: '0.85rem', marginTop: '0.25rem' }}>
              <button type="button" onClick={() => navigate(returnTo)} className="btn btn-secondary" style={{ flex: 1, padding: '0.85rem' }}>
                취소
              </button>
              <button type="submit" className="btn" style={{ flex: 2, padding: '0.85rem' }} disabled={saving}>
                {saving ? <RefreshCw className="spin-icon" size={18} /> : <Save size={18} />}
                {saving ? '저장 중...' : currentConfig.configId ? '변경사항 저장' : '프로그램 생성 및 알람 활성화'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </>
  );
}
