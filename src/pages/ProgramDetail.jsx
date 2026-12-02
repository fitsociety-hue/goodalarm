import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import {
  fetchAllProgramsAndLogs, getApplicantsApi, getLogsApi, syncProgramApi,
  resendApplicantApi, toggleProgramStatusWithGas, testWebhookApi,
  deleteProgramWithGas, checkGasVersionApi, syncAllTriggersApi,
  isIndependentGasUrl,
} from '../services/api';
import {
  getCategoryMeta, getProgramStatus, getCapacityPercentage, formatPeriodLabel,
  buildPreviewMessage, exportApplicantsToCsv, getTodayKst,
} from '../utils/programHelpers';
import {
  ArrowLeft, Users, Calendar, Bell, Zap, Edit2, Trash2, Play, Pause, RefreshCw,
  Download, Send, Wifi, ExternalLink, Copy, Search, Activity, Settings,
  CheckCircle2, Clock, AlertCircle, FileSpreadsheet, ArrowUpDown, MessageSquare, Server,
} from 'lucide-react';

export default function ProgramDetail() {
  const { configId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const [user, setUser] = useState(null);
  const [config, setConfig] = useState(location.state?.config || null);
  const [loadingConfig, setLoadingConfig] = useState(!location.state?.config);

  const [activeTab, setActiveTab] = useState('applicants'); // applicants | logs | settings
  const [applicantsData, setApplicantsData] = useState({
    headers: [],
    applicants: [],
    sheetName: '',
    totalApplicants: 0,
    lastCheckedRow: 0,
    pendingCount: 0,
  });
  const [loadingApplicants, setLoadingApplicants] = useState(false);
  const [applicantsError, setApplicantsError] = useState('');

  const [logs, setLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const [gasVersion, setGasVersion] = useState(null);
  const [syncingTriggers, setSyncingTriggers] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [sortNewestFirst, setSortNewestFirst] = useState(true);

  const [syncing, setSyncing] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [resendingRow, setResendingRow] = useState({});
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  const [message, setMessage] = useState({ type: '', text: '' });
  const toastTimer = useRef(null);

  const showMessage = useCallback((type, text) => {
    setMessage({ type, text });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setMessage({ type: '', text: '' }), 6000);
  }, []);

  const fetchApplicants = useCallback(async (userId, gasUrl = '') => {
    setLoadingApplicants(true);
    setApplicantsError('');
    try {
      const res = await getApplicantsApi(userId, configId, gasUrl);
      if (res?.success) {
        setApplicantsData({
          headers: res.headers || [],
          applicants: res.applicants || [],
          sheetName: res.sheetName || '',
          totalApplicants: res.totalApplicants || 0,
          lastCheckedRow: res.lastCheckedRow || 0,
          pendingCount: res.pendingCount || 0,
        });
        setConfig((prev) =>
          prev
            ? {
                ...prev,
                applicantCount: res.totalApplicants || 0,
                lastCheckedRow: res.lastCheckedRow ?? prev.lastCheckedRow,
                pendingCount: res.pendingCount || 0,
                sheetName: res.sheetName || prev.sheetName,
              }
            : prev
        );
      } else if (res?.isLegacyGas) {
        setApplicantsError('실시간 신청자 명단 조회는 최신 GAS(v6.3) 배포가 필요합니다. [설정 수정]에서 이 프로그램의 최신 GAS URL을 입력해주세요.');
      } else {
        setApplicantsError(res?.message || '신청자 목록을 불러올 수 없습니다. 프로그램의 GAS URL 및 시트 권한을 확인해주세요.');
      }
    } catch {
      setApplicantsError('서버 통신 오류가 발생했습니다.');
    } finally {
      setLoadingApplicants(false);
    }
  }, [configId]);

  const fetchProgramLogs = useCallback(async (userId, gasUrl = '') => {
    setLoadingLogs(true);
    try {
      const res = await getLogsApi(userId, configId, gasUrl);
      if (res?.success) setLogs(res.logs || []);
    } catch {
      /* silent */
    } finally {
      setLoadingLogs(false);
    }
  }, [configId]);

  const fetchGasInfo = useCallback(async (gasUrl = '') => {
    try {
      const res = await checkGasVersionApi(gasUrl);
      setGasVersion(res?.version || null);
    } catch {
      setGasVersion(null);
    }
  }, []);

  const loadProgramAll = useCallback(async (userId) => {
    setLoadingConfig(true);
    try {
      const res = await fetchAllProgramsAndLogs(userId);
      const found = (res?.configs || []).find((c) => c.configId === configId) || null;
      setConfig(found);
      if (found) {
        const targetGas = found.gasUrl || '';
        await Promise.all([
          fetchApplicants(userId, targetGas),
          fetchProgramLogs(userId, targetGas),
          fetchGasInfo(targetGas),
        ]);
      }
    } catch {
      showMessage('error', '프로그램 정보를 불러오는데 실패했습니다.');
    } finally {
      setLoadingConfig(false);
    }
  }, [configId, fetchApplicants, fetchProgramLogs, fetchGasInfo, showMessage]);

  useEffect(() => {
    const userData = localStorage.getItem('goodalarm_user');
    if (!userData) {
      navigate('/');
      return;
    }
    const parsed = JSON.parse(userData);
    setUser(parsed);
    loadProgramAll(parsed.userId);

    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, [navigate, loadProgramAll]);

  useEffect(() => {
    if (location.state?.toast) {
      showMessage(location.state.toast.type || 'success', location.state.toast.text);
      navigate(location.pathname, { replace: true, state: { config: location.state.config || null } });
    }
  }, [location.pathname, location.state, navigate, showMessage]);

  const targetGasUrl = config?.gasUrl || '';

  const handleToggleStatus = async () => {
    if (!user || !config) return;
    const nextActive = config.isActive === false;
    setToggling(true);
    try {
      const res = await toggleProgramStatusWithGas(user.userId, config, nextActive);
      if (res?.success) {
        setConfig((prev) => ({ ...prev, isActive: nextActive }));
        showMessage('success', res.message);
        fetchProgramLogs(user.userId, targetGasUrl);
      } else {
        showMessage('error', res?.message || '상태 변경에 실패했습니다.');
      }
    } catch {
      showMessage('error', '서버 통신 오류');
    } finally {
      setToggling(false);
    }
  };

  const handleSyncAndSend = async () => {
    if (!user || !config) return;
    setSyncing(true);
    try {
      const res = await syncProgramApi(user.userId, config.configId, true, targetGasUrl);
      showMessage(res?.success ? 'success' : 'error', res?.message || '동기화 실패');
      await Promise.all([
        fetchApplicants(user.userId, targetGasUrl),
        fetchProgramLogs(user.userId, targetGasUrl),
      ]);
    } catch {
      showMessage('error', '동기화 중 오류가 발생했습니다.');
    } finally {
      setSyncing(false);
    }
  };

  const handleSyncProgramTriggers = async () => {
    setSyncingTriggers(true);
    try {
      const res = await syncAllTriggersApi(targetGasUrl);
      showMessage(res?.success ? 'success' : 'error', res?.message || '트리거 동기화 실패');
      if (res?.success && user) {
        await loadProgramAll(user.userId);
      }
    } catch {
      showMessage('error', '트리거 동기화 중 오류가 발생했습니다.');
    } finally {
      setSyncingTriggers(false);
    }
  };

  const handleResendRow = async (rowNumber) => {
    if (!user || !config) return;
    setResendingRow((prev) => ({ ...prev, [rowNumber]: true }));
    try {
      const res = await resendApplicantApi(user.userId, config.configId, rowNumber, targetGasUrl);
      showMessage(res?.success ? 'success' : 'error', res?.message || '재발송 실패');
      if (res?.success) fetchProgramLogs(user.userId, targetGasUrl);
    } catch {
      showMessage('error', '재발송 중 오류가 발생했습니다.');
    } finally {
      setResendingRow((prev) => ({ ...prev, [rowNumber]: false }));
    }
  };

  const handleTestWebhook = async () => {
    if (!user || !config) return;
    setTestingWebhook(true);
    try {
      const res = await testWebhookApi(user.userId, config.configId, targetGasUrl);
      showMessage(res?.success ? 'success' : 'error', res?.message || '테스트 실패');
      if (res?.success) fetchProgramLogs(user.userId, targetGasUrl);
    } catch {
      showMessage('error', '웹훅 테스트 중 오류 발생');
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleCopyText = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      showMessage('success', `${label} 클립보드에 복사되었습니다.`);
    } catch {
      showMessage('error', '복사에 실패했습니다.');
    }
  };

  const handleExportCsv = () => {
    if (!config || applicantsData.applicants.length === 0) {
      showMessage('error', '내보낼 신청자 데이터가 없습니다.');
      return;
    }
    exportApplicantsToCsv(config.name, applicantsData.headers, applicantsData.applicants);
    showMessage('success', `${applicantsData.applicants.length}명의 신청자 명단을 CSV로 다운로드했습니다.`);
  };

  const handleDelete = async () => {
    if (!user || !config) return;
    setIsDeleteModalOpen(false);
    try {
      const res = await deleteProgramWithGas(user.userId, config);
      navigate('/dashboard', {
        state: { toast: { type: res?.success ? 'success' : 'error', text: res?.message || '프로그램이 삭제되었습니다.' } },
      });
    } catch {
      showMessage('error', '서버 통신 오류');
    }
  };

  const displayedApplicants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const indexed = applicantsData.applicants.map((item, idx) => ({ ...item, orderNum: idx + 1 }));
    const list = indexed.filter((item) => {
      if (!q) return true;
      return (item.values || []).some((v) => String(v || '').toLowerCase().includes(q));
    });
    return sortNewestFirst ? [...list].reverse() : list;
  }, [applicantsData.applicants, searchQuery, sortNewestFirst]);

  if (!user) return null;

  if (loadingConfig && !config) {
    return (
      <div className="container flex-center min-h-screen">
        <div className="glass-panel" style={{ textAlign: 'center', padding: '2.5rem 3rem' }}>
          <RefreshCw size={28} className="spin-icon" color="var(--primary)" style={{ marginBottom: '0.75rem' }} />
          <p>프로그램 정보를 불러오는 중...</p>
        </div>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="container flex-center min-h-screen">
        <div className="glass-panel" style={{ textAlign: 'center', maxWidth: '460px' }}>
          <AlertCircle size={42} color="#DC2626" style={{ marginBottom: '0.75rem' }} />
          <h2 style={{ marginBottom: '0.5rem' }}>프로그램을 찾을 수 없습니다</h2>
          <p style={{ marginBottom: '1.5rem' }}>삭제되었거나 접근 권한이 없는 프로그램입니다.</p>
          <button onClick={() => navigate('/dashboard')} className="btn">
            <ArrowLeft size={16} /> 대시보드로 돌아가기
          </button>
        </div>
      </div>
    );
  }

  const todayStr = getTodayKst();
  const catMeta = getCategoryMeta(config.category);
  const statusMeta = getProgramStatus(config, todayStr);
  const applicantCount = applicantsData.totalApplicants || Number(config.applicantCount) || 0;
  const capacity = Number(config.capacity) || 0;
  const pct = getCapacityPercentage(applicantCount, capacity);
  const remainingSeats = capacity > 0 ? capacity - applicantCount : null;
  const barColor = pct >= 100 ? '#DC2626' : pct >= 80 ? '#D97706' : '#4F46E5';
  const hasIndependentGas = isIndependentGasUrl(config.gasUrl);
  const previewText = buildPreviewMessage(
    { ...config, applicantCount: applicantCount + 1 },
    applicantsData.headers
  );

  return (
    <>
      {/* ── 토스트 메시지 (뷰포트 고정) ── */}
      {message.text && (
        <div className={`toast-banner ${message.type === 'error' ? 'toast-error' : 'toast-success'}`}>
          {message.text}
        </div>
      )}

      <div className="container animate-fade-in">
        {/* ── 상단 네비게이션 ── */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
          <button onClick={() => navigate('/dashboard')} className="btn btn-secondary btn-sm">
            <ArrowLeft size={15} /> 전체 프로그램 목록
          </button>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {config.formUrl && (
              <>
                <button onClick={() => handleCopyText(config.formUrl, '구글 설문 신청 링크가')} className="btn btn-secondary btn-sm">
                  <Copy size={14} /> 설문 링크 복사
                </button>
                <a href={config.formUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm" style={{ textDecoration: 'none' }}>
                  <ExternalLink size={14} /> 설문 열기
                </a>
              </>
            )}
            <a href={config.sheetUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm" style={{ textDecoration: 'none' }}>
              <FileSpreadsheet size={14} /> 스프레드시트 열기
            </a>
          </div>
        </div>

        {/* ── 프로그램 헤더 카드 ── */}
        <header className="glass-panel" style={{ marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}>
            <div style={{ flex: '1 1 360px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center', marginBottom: '0.6rem' }}>
                <span className="pill" style={{ background: catMeta.bg, color: catMeta.color, borderColor: catMeta.border }}>
                  {catMeta.label}
                </span>
                <span className="pill" style={{ background: statusMeta.bg, color: statusMeta.color, borderColor: statusMeta.border }}>
                  {statusMeta.label}
                </span>
                <span className="pill" style={{ background: hasIndependentGas ? '#F0F9FF' : '#F3F4F6', color: hasIndependentGas ? '#0369A1' : '#4B5563', borderColor: hasIndependentGas ? '#BAE6FD' : '#D1D5DB' }}>
                  <Server size={11} /> {hasIndependentGas ? '개별 독립 GAS' : '기본 공용 GAS'}
                  {gasVersion ? ` (v${(gasVersion / 10).toFixed(1)})` : ''}
                </span>
                {applicantsData.pendingCount > 0 && (
                  <span className="pill" style={{ background: '#FEF3C7', color: '#B45309', borderColor: '#FCD34D' }}>
                    미발송 알림 {applicantsData.pendingCount}건
                  </span>
                )}
              </div>
              <h1 style={{ fontSize: '1.55rem', marginBottom: '0.35rem' }}>{config.name}</h1>
              {config.description && (
                <p style={{ fontSize: '0.92rem', marginBottom: '0.4rem', color: 'var(--text-secondary)' }}>
                  {config.description}
                </p>
              )}
              <div style={{ fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                {config.manager && <span>담당: <strong>{config.manager}</strong> · </span>}
                <span>시트 탭: <strong>{applicantsData.sheetName || config.sheetName || '연동 시트'}</strong></span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                onClick={handleToggleStatus}
                disabled={toggling}
                className={`btn btn-sm ${config.isActive !== false ? 'btn-warning' : 'btn-success'}`}
              >
                {toggling
                  ? <RefreshCw size={14} className="spin-icon" />
                  : config.isActive !== false
                    ? <><Pause size={14} /> 알람 일시정지</>
                    : <><Play size={14} /> 알람 운영 재개</>}
              </button>
              <button
                onClick={() => navigate('/config', { state: { config, returnTo: `/program/${config.configId}` } })}
                className="btn btn-secondary btn-sm"
              >
                <Edit2 size={14} /> 설정 · GAS 수정
              </button>
              <button onClick={() => setIsDeleteModalOpen(true)} className="btn btn-danger btn-sm">
                <Trash2 size={14} /> 삭제
              </button>
            </div>
          </div>
        </header>

        {/* ── 요약 카드 3종 ── */}
        <section className="detail-summary-grid">
          <div className="glass-panel" style={{ padding: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <Users size={16} color="var(--primary)" /> 신청 · 모집 현황
              </span>
              {capacity > 0 && (
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: remainingSeats <= 0 ? '#DC2626' : '#059669' }}>
                  {remainingSeats > 0 ? `잔여 ${remainingSeats}석` : remainingSeats === 0 ? '정원 마감' : `정원 ${Math.abs(remainingSeats)}명 초과`}
                </span>
              )}
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.45rem' }}>
              {applicantCount.toLocaleString()}명
              {capacity > 0 && (
                <span style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-muted)', marginLeft: '0.4rem' }}>
                  / 정원 {capacity.toLocaleString()}명 ({pct}%)
                </span>
              )}
            </div>
            {capacity > 0 ? (
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${pct}%`, background: barColor }} />
              </div>
            ) : (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>정원 제한 없음 (상시 접수)</div>
            )}
          </div>

          <div className="glass-panel" style={{ padding: '1.25rem' }}>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.65rem' }}>
              <Calendar size={16} color="var(--primary)" /> 운영 기간 · 알람 규칙
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.85rem', color: 'var(--text-main)' }}>
              <div><strong>기간:</strong> {formatPeriodLabel(config.startDate, config.endDate)}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <Bell size={14} color="var(--text-muted)" />
                <span>{config.weekdaysOnly ? '평일(월~금) 전용 · 주말분 월 9시 일괄' : '상시 알림 (주야/휴일 무관)'}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: config.isActive !== false ? '#059669' : '#B45309', fontWeight: 600 }}>
                <Zap size={14} />
                <span>{config.isActive !== false ? '즉시 알람 + 1분 폴링 백업 가동 중' : '현재 알람 일시정지됨'}</span>
              </div>
            </div>
          </div>

          <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '0.65rem' }}>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <Zap size={16} color="var(--primary)" /> 빠른 실행
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <button onClick={handleSyncAndSend} disabled={syncing} className="btn btn-sm" style={{ width: '100%' }}>
                <RefreshCw size={14} className={syncing ? 'spin-icon' : ''} />
                {syncing ? '동기화 및 발송 확인 중...' : `지금 동기화 & 미발송 발송 (${applicantsData.pendingCount}건)`}
              </button>
              <button onClick={handleTestWebhook} disabled={testingWebhook} className="btn btn-secondary btn-sm" style={{ width: '100%' }}>
                {testingWebhook ? <RefreshCw size={14} className="spin-icon" /> : <Wifi size={14} />}
                {testingWebhook ? '테스트 발송 중...' : '구글 챗 웹훅 연결 테스트'}
              </button>
            </div>
          </div>
        </section>

        {/* ── 메인 관리 탭 컨테이너 ── */}
        <section className="glass-panel">
          <div className="tab-bar">
            <button
              type="button"
              onClick={() => setActiveTab('applicants')}
              className={`tab-btn ${activeTab === 'applicants' ? 'active' : ''}`}
            >
              <Users size={16} /> 신청자 명단 관리
              <span className="tab-count">{applicantsData.applicants.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('logs')}
              className={`tab-btn ${activeTab === 'logs' ? 'active' : ''}`}
            >
              <Activity size={16} /> 개별 알람 기록
              <span className="tab-count">{logs.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`tab-btn ${activeTab === 'settings' ? 'active' : ''}`}
            >
              <Settings size={16} /> 개별 GAS · 설정 상세
            </button>
          </div>

          {/* ═══ 탭 1: 신청자 명단 관리 ═══ */}
          {activeTab === 'applicants' && (
            <div>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
                <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: '420px' }}>
                  <Search size={15} color="var(--text-muted)" style={{ position: 'absolute', left: '0.8rem', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    className="input-field"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="신청자 이름, 연락처, 응답 내용 검색..."
                    style={{ paddingLeft: '2.3rem', paddingTop: '0.5rem', paddingBottom: '0.5rem', fontSize: '0.86rem' }}
                  />
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setSortNewestFirst((v) => !v)}
                    className="btn btn-secondary btn-sm"
                  >
                    <ArrowUpDown size={14} /> {sortNewestFirst ? '최신 신청순' : '최초 신청순'}
                  </button>
                  <button
                    type="button"
                    onClick={() => fetchApplicants(user.userId, targetGasUrl)}
                    disabled={loadingApplicants}
                    className="btn btn-secondary btn-sm"
                  >
                    <RefreshCw size={14} className={loadingApplicants ? 'spin-icon' : ''} /> 새로고침
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    disabled={applicantsData.applicants.length === 0}
                    className="btn btn-success btn-sm"
                  >
                    <Download size={14} /> 엑셀(CSV) 다운로드
                  </button>
                </div>
              </div>

              {loadingApplicants && applicantsData.applicants.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-muted)' }}>
                  <RefreshCw size={26} className="spin-icon" style={{ marginBottom: '0.6rem', opacity: 0.6 }} />
                  <p>스프레드시트에서 신청자 목록을 불러오는 중...</p>
                </div>
              ) : applicantsError ? (
                <div style={{
                  padding: '1.5rem', borderRadius: '10px', background: '#FEF2F2',
                  border: '1px solid #FECACA', color: '#B91C1C', textAlign: 'center'
                }}>
                  <AlertCircle size={28} style={{ marginBottom: '0.5rem' }} />
                  <p style={{ color: '#B91C1C', fontWeight: 600, marginBottom: '0.9rem' }}>{applicantsError}</p>
                  <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                    <button onClick={() => fetchApplicants(user.userId, targetGasUrl)} className="btn btn-secondary btn-sm">다시 시도</button>
                    <button
                      onClick={() => navigate('/config', { state: { config, returnTo: `/program/${config.configId}` } })}
                      className="btn btn-sm"
                    >
                      <Edit2 size={13} /> 개별 GAS URL 설정하기
                    </button>
                  </div>
                </div>
              ) : displayedApplicants.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-muted)' }}>
                  <Users size={42} style={{ opacity: 0.2, marginBottom: '0.6rem' }} />
                  <p>{searchQuery ? '검색 결과가 없습니다.' : '아직 등록된 신청자가 없습니다.'}</p>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th style={{ width: '56px' }}>순번</th>
                        <th style={{ width: '105px' }}>알림 상태</th>
                        {applicantsData.headers.map((header, idx) => (
                          <th key={idx}>{header || `항목 ${idx + 1}`}</th>
                        ))}
                        <th style={{ width: '96px', textAlign: 'center' }}>작업</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedApplicants.map((item) => (
                        <tr key={item.rowNumber}>
                          <td style={{ fontWeight: 700, color: 'var(--text-muted)' }}>#{item.orderNum}</td>
                          <td>
                            {item.notified ? (
                              <span className="pill" style={{ background: '#D1FAE5', color: '#065F46', borderColor: '#A7F3D0' }}>
                                <CheckCircle2 size={12} /> 발송완료
                              </span>
                            ) : (
                              <span className="pill" style={{ background: '#FEF3C7', color: '#92400E', borderColor: '#FDE68A' }}>
                                <Clock size={12} /> 미발송
                              </span>
                            )}
                          </td>
                          {applicantsData.headers.map((_, colIdx) => (
                            <td key={colIdx}>{item.values?.[colIdx] || '-'}</td>
                          ))}
                          <td style={{ textAlign: 'center' }}>
                            <button
                              type="button"
                              onClick={() => handleResendRow(item.rowNumber)}
                              disabled={!!resendingRow[item.rowNumber]}
                              className="btn btn-secondary btn-sm"
                              style={{ padding: '0.32rem 0.6rem', fontSize: '0.76rem' }}
                              title="이 신청자 알림을 구글 챗으로 재발송"
                            >
                              {resendingRow[item.rowNumber]
                                ? <RefreshCw size={12} className="spin-icon" />
                                : <><Send size={12} /> 재발송</>}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ═══ 탭 2: 개별 알람 기록 ═══ */}
          {activeTab === 'logs' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <p style={{ margin: 0, fontSize: '0.88rem' }}>
                  <strong>{config.name}</strong>에서 발송된 최근 알림 및 상태 변경 이력입니다.
                </p>
                <button onClick={() => fetchProgramLogs(user.userId, targetGasUrl)} disabled={loadingLogs} className="btn btn-secondary btn-sm">
                  <RefreshCw size={14} className={loadingLogs ? 'spin-icon' : ''} /> 새로고침
                </button>
              </div>

              {loadingLogs && logs.length === 0 ? (
                <p style={{ textAlign: 'center', padding: '2.5rem' }}>로그를 불러오는 중...</p>
              ) : logs.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-muted)' }}>
                  <Bell size={40} style={{ opacity: 0.2, marginBottom: '0.6rem' }} />
                  <p>이 프로그램에 기록된 알람 이력이 아직 없습니다.</p>
                </div>
              ) : (
                <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.65rem', maxHeight: '520px', overflowY: 'auto' }}>
                  {logs.map((log, idx) => {
                    const isSuccess = log.message.includes('성공');
                    const isError = log.message.includes('실패') || log.message.includes('오류');
                    return (
                      <li
                        key={`${log.timestamp}-${idx}`}
                        style={{
                          padding: '0.9rem 1rem',
                          background: isSuccess ? 'rgba(209,250,229,0.5)' : isError ? 'rgba(254,226,226,0.55)' : 'rgba(255,255,255,0.75)',
                          border: `1px solid ${isSuccess ? '#A7F3D0' : isError ? '#FECACA' : 'var(--border-subtle)'}`,
                          borderRadius: '10px',
                        }}
                      >
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
                          {new Date(log.timestamp).toLocaleString('ko-KR')}
                        </div>
                        <div style={{ fontSize: '0.88rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.5, color: isError ? '#B91C1C' : 'var(--text-main)' }}>
                          {log.message}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {/* ═══ 탭 3: 개별 GAS · 설정 상세 ═══ */}
          {activeTab === 'settings' && (
            <div style={{ display: 'grid', gap: '1.25rem' }}>
              <div className="form-section">
                <div className="form-section-title" style={{ color: '#0F766E' }}>
                  <MessageSquare size={18} /> 구글 챗 발송 메시지 미리보기
                </div>
                <div className="chat-preview">{previewText}</div>
              </div>

              <div className="form-section">
                <div className="form-section-title">
                  <Server size={18} /> 개별 GAS 백엔드 · 연동 설정 상세
                </div>
                <div style={{ display: 'grid', gap: '0.75rem', fontSize: '0.88rem' }}>
                  <div>
                    <strong>실행 백엔드 모드:</strong>{' '}
                    {hasIndependentGas ? '개별 독립 GAS 웹 앱' : '기본 공용 GAS 서버'}
                    {gasVersion ? ` (Backend v${(gasVersion / 10).toFixed(1)})` : ''}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <strong>개별 GAS URL:</strong>
                    <code style={{ fontSize: '0.8rem', background: '#F1F5F9', padding: '0.2rem 0.5rem', borderRadius: '4px', wordBreak: 'break-all' }}>
                      {config.gasUrl || '(기본 공용 서버 사용 중)'}
                    </code>
                    {config.gasUrl && (
                      <button onClick={() => handleCopyText(config.gasUrl, '개별 GAS URL이')} className="btn btn-secondary btn-sm" style={{ padding: '0.22rem 0.55rem', fontSize: '0.75rem' }}>
                        <Copy size={12} /> 복사
                      </button>
                    )}
                  </div>
                  <div><strong>분류 / 담당자:</strong> {config.category || '프로그램'} / {config.manager || '미지정'}</div>
                  <div><strong>운영 기간:</strong> {formatPeriodLabel(config.startDate, config.endDate)}</div>
                  <div><strong>마지막 알림 처리 행:</strong> {config.lastCheckedRow || 0}행</div>
                  <div><strong>폼 트리거 상태:</strong> {config.formTriggerId ? `✅ 실시간 트리거 연동됨 (${config.formTriggerId})` : '⏳ 1분 폴링 백업 (자동 복구 대기)'}</div>
                  {config.customMessage && <div><strong>커스텀 안내문:</strong> {config.customMessage}</div>}
                  <div style={{ wordBreak: 'break-all' }}>
                    <strong>스프레드시트 URL:</strong>{' '}
                    <a href={config.sheetUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--primary)' }}>
                      {config.sheetUrl}
                    </a>
                  </div>
                  {config.formUrl && (
                    <div style={{ wordBreak: 'break-all' }}>
                      <strong>구글 설문지 URL:</strong>{' '}
                      <a href={config.formUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--primary)' }}>
                        {config.formUrl}
                      </a>
                    </div>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <strong>웹훅 URL:</strong>
                    <code style={{ fontSize: '0.8rem', background: '#F1F5F9', padding: '0.2rem 0.5rem', borderRadius: '4px' }}>
                      {config.chatWebhook ? `${config.chatWebhook.slice(0, 48)}...` : '미등록'}
                    </code>
                    {config.chatWebhook && (
                      <button onClick={() => handleCopyText(config.chatWebhook, '웹훅 URL이')} className="btn btn-secondary btn-sm" style={{ padding: '0.22rem 0.55rem', fontSize: '0.75rem' }}>
                        <Copy size={12} /> 복사
                      </button>
                    )}
                  </div>
                </div>
                <div style={{ marginTop: '1.1rem', display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <button
                    onClick={() => navigate('/config', { state: { config, returnTo: `/program/${config.configId}` } })}
                    className="btn btn-sm"
                  >
                    <Edit2 size={14} /> 개별 GAS URL · 설정 수정하기
                  </button>
                  <button
                    onClick={handleSyncProgramTriggers}
                    disabled={syncingTriggers}
                    className="btn btn-secondary btn-sm"
                  >
                    <RefreshCw size={14} className={syncingTriggers ? 'spin-icon' : ''} />
                    {syncingTriggers ? '트리거 동기화 중...' : '이 프로그램 GAS 트리거 동기화'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* ── 삭제 확인 모달 (뷰포트 고정) ── */}
      {isDeleteModalOpen && (
        <div className="modal-backdrop">
          <div className="glass-panel animate-fade-in" style={{ width: '420px', maxWidth: '100%', textAlign: 'center', background: 'white' }}>
            <Trash2 size={44} color="#DC2626" style={{ marginBottom: '0.85rem' }} />
            <h2 style={{ marginBottom: '0.5rem' }}>프로그램을 삭제하시겠습니까?</h2>
            <p style={{ marginBottom: '1.75rem', fontSize: '0.92rem' }}>
              <strong>{config.name}</strong> 프로그램 및 연결된 자동 알람 설정이 삭제됩니다.<br />
              <span style={{ fontSize: '0.82rem' }}>(구글 스프레드시트 원본 데이터는 삭제되지 않습니다.)</span>
            </p>
            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button onClick={() => setIsDeleteModalOpen(false)} className="btn btn-secondary" style={{ flex: 1 }}>취소</button>
              <button onClick={handleDelete} className="btn btn-danger" style={{ flex: 1 }}>삭제하기</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
