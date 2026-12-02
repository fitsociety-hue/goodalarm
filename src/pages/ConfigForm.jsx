import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  addConfigApi, updateConfigApi, verifySheetApi, testWebhookDirectApi,
  checkGasVersionApi, getBaseUrl, setBaseUrl,
  getCachedServiceEmail, setCachedServiceEmail, saveLocalProgramMeta,
} from '../services/api';
import {
  PROGRAM_CATEGORIES, buildPreviewMessage, formatDateLabel, setSheetUrlGid,
} from '../utils/programHelpers';
import {
  ArrowLeft, Save, RefreshCw, CheckCircle2, AlertCircle, FileSpreadsheet,
  BellRing, FolderPlus, MessageSquare, Link2, Wifi, Copy, Layers, Sparkles, Settings, Check,
} from 'lucide-react';

function getSheetUrlError(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return '구글 폼 응답 스프레드시트 URL을 입력해주세요.';
  if (url.includes('script.google.com')) {
    return '구글 앱스 스크립트(GAS) 배포 URL이 입력되었습니다. 여기에는 설문 응답이 저장되는 구글 스프레드시트 주소(https://docs.google.com/spreadsheets/d/...)를 입력해주세요. (GAS 배포 URL은 메인 화면 우측 상단 [시스템 연결]에 1회만 등록합니다.)';
  }
  if (url.includes('docs.google.com/forms') || url.includes('forms.gle')) {
    return '구글 설문지 주소가 입력되었습니다. 구글 설문지 [응답] 탭 → [Sheets에서 보기]로 열린 스프레드시트 주소(https://docs.google.com/spreadsheets/d/...)를 입력해주세요.';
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
  const [verifying, setVerifying] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [sheetInfo, setSheetInfo] = useState(null);
  const [serviceEmail, setServiceEmail] = useState(() => getCachedServiceEmail());
  const [showGasBar, setShowGasBar] = useState(false);
  const [gasUrlInput, setGasUrlInput] = useState(() => getBaseUrl());
  const [savingGasUrl, setSavingGasUrl] = useState(false);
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
    if (name === 'sheetUrl') setSheetInfo(null);
    setCurrentConfig((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    }
    if (submitError) setSubmitError('');
  };

  const runVerifySheet = async (targetUrl) => {
    const sheetErr = getSheetUrlError(targetUrl);
    if (sheetErr) {
      setFieldErrors((prev) => ({ ...prev, sheetUrl: sheetErr }));
      setSubmitError(sheetErr);
      showMessage('error', sheetErr);
      return;
    }
    setVerifying(true);
    setFieldErrors((prev) => ({ ...prev, sheetUrl: '' }));
    try {
      const res = await verifySheetApi(targetUrl.trim());
      if (res?.serviceEmail) {
        setServiceEmail(res.serviceEmail);
        setCachedServiceEmail(res.serviceEmail);
      }
      if (res?.success) {
        setSheetInfo(res);
        showMessage('success', res.message);
      } else if (res?.isLegacyGas || !res || Object.keys(res).length === 0 || res?.message?.includes('알 수 없는 액션')) {
        const notice = '스프레드시트 공유 권한 문제가 아닙니다! 현재 연결된 GAS 백엔드가 구버전이어서 [연결 확인] 미리보기를 지원하지 않습니다. 지금 바로 하단 [프로그램 생성 및 알람 활성화]로 저장하거나, 최신 Code.gs(v6.2)를 GAS에 배포 후 대시보드 우측 상단 [시스템 연결]에 새 배포 URL을 저장해주세요.';
        setSheetInfo({ success: false, legacyNotice: true, message: notice });
        showMessage('error', '현재 연결된 GAS 백엔드가 구버전입니다. 아래 안내를 확인해주세요.');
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
      });
      if (res?.isLegacyGas || res?.message?.includes('알 수 없는 액션')) {
        showMessage('error', '저장 전 사전 웹훅 테스트는 최신 GAS(v6.2) 배포 후 사용할 수 있습니다. 먼저 저장한 뒤 대시보드에서 테스트해주세요.');
      } else {
        showMessage(res?.success ? 'success' : 'error', res?.message || '웹훅 테스트 실패');
      }
    } catch {
      showMessage('error', '웹훅 테스트 중 통신 오류가 발생했습니다.');
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleCopyServiceEmail = async () => {
    if (!serviceEmail) return;
    try {
      await navigator.clipboard.writeText(serviceEmail);
      showMessage('success', '백엔드 공유용 구글 계정이 복사되었습니다.');
    } catch {
      showMessage('error', '복사에 실패했습니다.');
    }
  };

  const handleSaveGasUrlAndRetry = async (retrySheet = true) => {
    const cleanGas = gasUrlInput.trim();
    if (!cleanGas.includes('script.google.com') || !cleanGas.endsWith('/exec')) {
      showMessage('error', '올바른 GAS 웹 앱 URL(https://script.google.com/macros/s/.../exec)을 입력해주세요.');
      return;
    }
    setSavingGasUrl(true);
    try {
      setBaseUrl(cleanGas);
      const verRes = await checkGasVersionApi();
      if (verRes?.serviceEmail) {
        setServiceEmail(verRes.serviceEmail);
        setCachedServiceEmail(verRes.serviceEmail);
      }
      if (verRes?.success && verRes?.version) {
        showMessage('success', `✅ 새 GAS URL이 저장되었습니다! (Backend v${(verRes.version / 10).toFixed(1)})`);
        setShowGasBar(false);
      } else {
        showMessage('error', 'GAS URL은 저장되었으나 버전을 확인할 수 없습니다. 배포 설정(새 버전 / 모든 사용자)을 확인해주세요.');
      }
      if (retrySheet && currentConfig.sheetUrl.trim()) {
        await runVerifySheet(currentConfig.sheetUrl);
      }
    } catch {
      showMessage('error', 'GAS 연결 확인 중 오류가 발생했습니다.');
    } finally {
      setSavingGasUrl(false);
    }
  };

  const validateAll = () => {
    const errors = {};
    if (!currentConfig.name.trim()) {
      errors.name = '프로그램 / 교육 / 행사명을 입력해주세요.';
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
      formUrl: currentConfig.formUrl.trim(),
      sheetUrl: currentConfig.sheetUrl.trim(),
      chatWebhook: currentConfig.chatWebhook.trim(),
      customMessage: currentConfig.customMessage.trim(),
      capacity: currentConfig.capacity ? parseInt(currentConfig.capacity, 10) : 0,
    };

    setSaving(true);
    try {
      const res = currentConfig.configId
        ? await updateConfigApi(user.userId, currentConfig.configId, payload)
        : await addConfigApi(user.userId, payload);

      if (res && res.success) {
        const metaKey = res.configId || currentConfig.configId || payload.sheetUrl;
        saveLocalProgramMeta(metaKey, payload);
        if (payload.sheetUrl) saveLocalProgramMeta(payload.sheetUrl, payload);

        navigate(returnTo, {
          state: { toast: { type: 'success', text: res.message || '저장되었습니다.' } },
        });
      } else if (res && Object.keys(res).length === 0) {
        const msg = '🚫 GAS 서버 응답이 비어 있습니다. 대시보드 우측 상단 [시스템 연결]에서 GAS URL을 확인해주세요.';
        setSubmitError(msg);
        showMessage('error', msg);
      } else {
        const msg = res?.message || '저장에 실패했습니다. 입력값 및 시트 공유 권한을 확인해주세요.';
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
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.15rem' }}>
          <button onClick={() => navigate(returnTo)} className="btn btn-secondary btn-sm">
            <ArrowLeft size={16} /> 돌아가기
          </button>
          <button type="button" onClick={() => setShowGasBar((v) => !v)} className="btn btn-secondary btn-sm">
            <Settings size={14} /> GAS 배포 URL 설정 {showGasBar ? '▲' : '▼'}
          </button>
        </div>

        {/* ── 폼 이탈 없이 바로 GAS 배포 URL 변경 가능 ── */}
        {showGasBar && (
          <div className="glass-panel" style={{ marginBottom: '1.15rem', padding: '1rem 1.25rem', border: '1px solid #C7D2FE' }}>
            <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--primary)', marginBottom: '0.45rem' }}>
              ⚙️ GAS 백엔드 웹 앱 배포 URL 설정 (입력 중인 폼 내용은 유지됩니다)
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <input
                type="text"
                className="input-field"
                value={gasUrlInput}
                onChange={(e) => setGasUrlInput(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                style={{ flex: 1, minWidth: '240px', fontSize: '0.82rem', padding: '0.5rem 0.7rem' }}
              />
              <button
                type="button"
                onClick={() => handleSaveGasUrlAndRetry(true)}
                disabled={savingGasUrl}
                className="btn btn-sm"
              >
                {savingGasUrl ? <><RefreshCw size={13} className="spin-icon" /> 확인 중...</> : <><Check size={13} /> 저장 및 연결 확인</>}
              </button>
            </div>
          </div>
        )}

        <section className="glass-panel">
          <div style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: '1rem', marginBottom: '1.25rem' }}>
            <h1 style={{ fontSize: '1.45rem', color: 'var(--primary)', marginBottom: '0.25rem' }}>
              {currentConfig.configId ? '프로그램 · 교육 설정 수정' : '새 프로그램 · 교육 만들기'}
            </h1>
            <p style={{ fontSize: '0.88rem', margin: 0 }}>
              개별 구글 폼 응답 스프레드시트와 구글 챗 웹훅을 연결하면 프로그램별로 독립된 실시간 알람이 작동합니다.
            </p>
          </div>

          {/* ── 독립 연동 안내 배너 ── */}
          <div style={{
            background: '#EEF2FF', border: '1px solid #C7D2FE', borderRadius: '10px',
            padding: '0.85rem 1rem', marginBottom: '1.35rem', fontSize: '0.83rem', color: '#3730A3', lineHeight: 1.6
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, marginBottom: '0.25rem' }}>
              <Sparkles size={15} /> 프로그램별 독립 알람 자동 연동
            </div>
            <div>
              별도의 GAS 배포 없이, 아래에 <strong>이 프로그램의 구글 폼 응답 스프레드시트 URL</strong>과 <strong>구글 챗 웹훅 URL</strong>만 입력하면
              다른 교육·행사와 완전히 분리되어 독립적으로 알람을 발송합니다.
            </div>
            {serviceEmail && (
              <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <span>타 계정 시트 공유 대상:</span>
                <code style={{ background: 'white', padding: '0.15rem 0.45rem', borderRadius: '5px', border: '1px solid #C7D2FE', color: 'var(--primary)' }}>
                  {serviceEmail}
                </code>
                <button type="button" onClick={handleCopyServiceEmail} className="btn btn-secondary btn-sm" style={{ padding: '0.2rem 0.55rem', fontSize: '0.74rem' }}>
                  <Copy size={11} /> 복사
                </button>
              </div>
            )}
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
                    placeholder="예: 전략기획팀 홍길동"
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

            {/* ── 섹션 2: 구글 설문 · 스프레드시트 연동 ── */}
            <div className="form-section">
              <div className="form-section-title">
                <FileSpreadsheet size={18} /> 2. 구글 설문 · 응답 스프레드시트 연동 (독립 수집원)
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
                    {verifying ? <><RefreshCw size={15} className="spin-icon" /> 확인 중...</> : '연결 확인'}
                  </button>
                </div>
                {fieldErrors.sheetUrl ? (
                  <div className="field-error-text"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: '2px' }} /> {fieldErrors.sheetUrl}</div>
                ) : (
                  <small style={{ color: 'var(--text-muted)' }}>
                    구글 설문지 <strong>[응답] 탭 → [Sheets에서 보기]</strong>로 열린 <code>https://docs.google.com/spreadsheets/d/...</code> 주소를 붙여넣고 <strong>[연결 확인]</strong>을 눌러주세요.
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, marginBottom: sheetInfo.success || sheetInfo.legacyNotice ? '0.45rem' : 0 }}>
                      {sheetInfo.success ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                      {sheetInfo.message}
                    </div>

                    {/* 구버전 GAS 감지 시 입력 중인 폼에서 이탈하지 않고 바로 새 GAS URL 저장 가능 */}
                    {sheetInfo.legacyNotice && (
                      <div style={{
                        marginTop: '0.6rem', paddingTop: '0.65rem', borderTop: '1px solid #FDE68A',
                        display: 'flex', flexDirection: 'column', gap: '0.45rem'
                      }}>
                        <label htmlFor="inlineGasUrl" style={{ fontSize: '0.8rem', fontWeight: 700, color: '#92400E' }}>
                          새 GAS v6.2 배포 URL 입력 (입력 중인 내용은 그대로 유지됩니다)
                        </label>
                        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                          <input
                            id="inlineGasUrl"
                            type="text"
                            className="input-field"
                            value={gasUrlInput}
                            onChange={(e) => setGasUrlInput(e.target.value)}
                            placeholder="https://script.google.com/macros/s/.../exec"
                            style={{ flex: 1, minWidth: '220px', fontSize: '0.8rem', padding: '0.45rem 0.65rem' }}
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveGasUrlAndRetry(true)}
                            disabled={savingGasUrl}
                            className="btn btn-sm"
                            style={{ background: '#D97706' }}
                          >
                            {savingGasUrl ? <><RefreshCw size={13} className="spin-icon" /> 저장 중...</> : '저장 후 다시 연결 확인'}
                          </button>
                        </div>
                      </div>
                    )}

                    {sheetInfo.success && sheetInfo.headers?.length > 0 && (
                      <div style={{ fontSize: '0.79rem', color: '#047857', marginBottom: sheetInfo.sheets?.length > 1 ? '0.65rem' : 0 }}>
                        감지된 설문 항목: {sheetInfo.headers.filter(Boolean).join(', ')}
                      </div>
                    )}

                    {/* 시트 내 탭이 2개 이상이면 원하는 탭을 클릭하여 독립 지정 */}
                    {sheetInfo.success && sheetInfo.sheets?.length > 1 && (
                      <div style={{ paddingTop: '0.55rem', borderTop: '1px solid #A7F3D0' }}>
                        <div style={{ fontSize: '0.79rem', fontWeight: 700, marginBottom: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                          <Layers size={13} /> 이 스프레드시트의 시트 탭 선택 (선택한 탭만 독립 모니터링):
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

            {/* ── 섹션 3: 구글 챗 알람 설정 ── */}
            <div className="form-section">
              <div className="form-section-title">
                <BellRing size={18} /> 3. 구글 챗 독립 알람 설정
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
