import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { addConfigApi, updateConfigApi, verifySheetApi } from '../services/api';
import { PROGRAM_CATEGORIES, buildPreviewMessage, formatDateLabel } from '../utils/programHelpers';
import {
  ArrowLeft, Save, RefreshCw, CheckCircle2, AlertCircle, FileSpreadsheet,
  BellRing, FolderPlus, MessageSquare, Link2,
} from 'lucide-react';

function getSheetUrlError(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return '구글 폼 응답 스프레드시트 URL을 입력해주세요.';
  if (url.includes('script.google.com')) {
    return '구글 앱스 스크립트(GAS) 배포 URL이 입력되었습니다. 여기에는 설문 응답이 저장되는 구글 스프레드시트 주소(https://docs.google.com/spreadsheets/d/...)를 입력해주세요. (GAS 배포 URL은 대시보드 상단 [GAS 설정]에 입력합니다.)';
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
  const [sheetInfo, setSheetInfo] = useState(null);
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

  const handleVerifySheet = async () => {
    const sheetErr = getSheetUrlError(currentConfig.sheetUrl);
    if (sheetErr) {
      setFieldErrors((prev) => ({ ...prev, sheetUrl: sheetErr }));
      setSubmitError(sheetErr);
      showMessage('error', sheetErr);
      return;
    }
    setVerifying(true);
    setSheetInfo(null);
    setFieldErrors((prev) => ({ ...prev, sheetUrl: '' }));
    try {
      const res = await verifySheetApi(currentConfig.sheetUrl.trim());
      if (res?.success) {
        setSheetInfo(res);
        showMessage('success', res.message);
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
        navigate(returnTo, {
          state: { toast: { type: 'success', text: res.message || '저장되었습니다.' } },
        });
      } else if (res && Object.keys(res).length === 0) {
        const msg = '🚫 구글 앱스 스크립트 구버전이 실행 중입니다. v6.0 배포를 진행해주세요.';
        setSubmitError(msg);
        showMessage('error', msg);
      } else {
        const msg = res?.message || '저장에 실패했습니다. 입력값 및 GAS 배포 상태를 확인해주세요.';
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
        <button onClick={() => navigate(returnTo)} className="btn btn-secondary btn-sm" style={{ marginBottom: '1.25rem' }}>
          <ArrowLeft size={16} /> 돌아가기
        </button>

        <section className="glass-panel">
          <div style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: '1rem', marginBottom: '1.5rem' }}>
            <h1 style={{ fontSize: '1.45rem', color: 'var(--primary)', marginBottom: '0.25rem' }}>
              {currentConfig.configId ? '프로그램 · 교육 설정 수정' : '새 프로그램 · 교육 만들기'}
            </h1>
            <p style={{ fontSize: '0.88rem', margin: 0 }}>
              교육·프로그램·행사 정보를 등록하고 구글 설문 응답 시트와 구글 챗 알람을 연동하세요.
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
                  placeholder="예: 2026 상반기 디지털 리터러시 교육"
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
                    placeholder="예: 기획팀 홍길동"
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
                    placeholder="예: 30"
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
                <FileSpreadsheet size={18} /> 2. 구글 설문 · 스프레드시트 연동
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
                    onClick={handleVerifySheet}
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
                    설문지 [응답] 탭 → [Sheets에서 보기]로 열린 <code>https://docs.google.com/spreadsheets/d/...</code> 주소를 입력하세요. (특정 탭 지정 시 <code>#gid=...</code> 포함)
                  </small>
                )}

                {sheetInfo && (
                  <div style={{
                    marginTop: '0.7rem',
                    padding: '0.8rem 0.95rem',
                    borderRadius: '8px',
                    fontSize: '0.84rem',
                    background: sheetInfo.success ? '#ECFDF5' : '#FEF2F2',
                    border: `1px solid ${sheetInfo.success ? '#A7F3D0' : '#FECACA'}`,
                    color: sheetInfo.success ? '#065F46' : '#B91C1C',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, marginBottom: sheetInfo.success ? '0.35rem' : 0 }}>
                      {sheetInfo.success ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                      {sheetInfo.message}
                    </div>
                    {sheetInfo.success && sheetInfo.headers?.length > 0 && (
                      <div style={{ fontSize: '0.79rem', color: '#047857' }}>
                        감지된 설문 항목: {sheetInfo.headers.filter(Boolean).join(', ')}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* ── 섹션 3: 구글 챗 알람 설정 ── */}
            <div className="form-section">
              <div className="form-section-title">
                <BellRing size={18} /> 3. 구글 챗 알람 설정
              </div>

              <div className="input-group">
                <label htmlFor="chatWebhook">구글 챗 웹훅(Webhook) URL <span style={{ color: '#DC2626' }}>*</span></label>
                <input
                  type="text"
                  id="chatWebhook"
                  name="chatWebhook"
                  className={`input-field ${fieldErrors.chatWebhook ? 'input-error' : ''}`}
                  placeholder="https://chat.googleapis.com/v1/spaces/..."
                  value={currentConfig.chatWebhook}
                  onChange={handleConfigChange}
                />
                {fieldErrors.chatWebhook ? (
                  <div className="field-error-text"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: '2px' }} /> {fieldErrors.chatWebhook}</div>
                ) : (
                  <small style={{ color: 'var(--text-muted)' }}>이 프로그램의 신규 신청자 알림을 수신할 구글 챗 스페이스 웹훅 주소입니다.</small>
                )}
              </div>

              <div className="input-group">
                <label htmlFor="customMessage">알람 안내 문구 (선택)</label>
                <input
                  type="text"
                  id="customMessage"
                  name="customMessage"
                  className="input-field"
                  placeholder="예: 신청 접수 확인 후 1일 이내 안내 문자를 발송해주세요."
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
