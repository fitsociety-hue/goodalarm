import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  getConfigApi, deleteConfigApi, toggleConfigStatusApi, getLogsApi, testWebhookApi,
  checkGasVersionApi, syncAllTriggersApi, getBaseUrl, setBaseUrl,
  getCachedServiceEmail, setCachedServiceEmail, mergeLocalProgramMeta,
  deleteLocalProgramMeta, GAS_REQUIRED_VERSION,
} from '../services/api';
import {
  PROGRAM_CATEGORIES, getCategoryMeta, getProgramStatus, getCapacityPercentage,
  formatPeriodLabel, getTodayKst,
} from '../utils/programHelpers';
import {
  LogOut, RefreshCw, Bell, Activity, Plus, Edit2, Trash2, Calendar, Zap, Wifi,
  AlertTriangle, Check, Clock, Search, FolderKanban, Users, Play, Pause,
  ArrowRight, Link2, CheckCircle2, UserCheck, Settings, FileSpreadsheet, Copy, X,
} from 'lucide-react';

export default function Dashboard() {
  const [user, setUser] = useState(null);
  const [configs, setConfigs] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  const [testLoading, setTestLoading] = useState({});
  const [toggleLoading, setToggleLoading] = useState({});

  // GAS 시스템 설정 모달 상태 (메인 페이지 배너 대신 모달로 분리)
  const [gasOutdated, setGasOutdated] = useState(false);
  const [gasVersion, setGasVersion] = useState(null);
  const [serviceEmail, setServiceEmail] = useState(() => getCachedServiceEmail());
  const [isGasModalOpen, setIsGasModalOpen] = useState(false);
  const [gasUrlInput, setGasUrlInput] = useState('');
  const [urlSaved, setUrlSaved] = useState(false);
  const [syncingTriggers, setSyncingTriggers] = useState(false);

  // 프로그램 필터링 상태
  const [statusTab, setStatusTab] = useState('active'); // active | paused | expired | all
  const [tabInitialized, setTabInitialized] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('전체');
  const [searchQuery, setSearchQuery] = useState('');

  // 로그 필터링 상태
  const [logFilter, setLogFilter] = useState('all'); // all | success | error
  const [lastRefresh, setLastRefresh] = useState(null);

  // 삭제 모달
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [targetToDelete, setTargetToDelete] = useState(null);

  const autoRefreshTimer = useRef(null);
  const toastTimer = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();

  const showMessage = useCallback((type, text) => {
    setMessage({ type, text });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setMessage({ type: '', text: '' }), 6000);
  }, []);

  const checkGasVersion = useCallback(async () => {
    try {
      const res = await checkGasVersionApi();
      const ver = res?.version || null;
      setGasVersion(ver);
      setGasOutdated(!ver || ver < GAS_REQUIRED_VERSION);
      if (res?.serviceEmail) {
        setServiceEmail(res.serviceEmail);
        setCachedServiceEmail(res.serviceEmail);
      }
    } catch {
      setGasVersion(null);
      setGasOutdated(true);
    }
  }, []);

  const loadData = useCallback(async (userId) => {
    setLoading(true);
    try {
      const [configRes, logsRes] = await Promise.all([getConfigApi(userId), getLogsApi(userId)]);
      if (configRes?.success) {
        const merged = mergeLocalProgramMeta(configRes.configs || []);
        setConfigs(merged);
      }
      if (logsRes?.success) setLogs(logsRes.logs || []);
      setLastRefresh(new Date());
    } catch {
      showMessage('error', '데이터를 불러오는데 실패했습니다.');
    } finally {
      setLoading(false);
    }
  }, [showMessage]);

  const loadLogs = useCallback(async (userId) => {
    try {
      const res = await getLogsApi(userId);
      if (res?.success) {
        setLogs(res.logs || []);
        setLastRefresh(new Date());
      }
    } catch {
      /* silent refresh */
    }
  }, []);

  useEffect(() => {
    const userData = localStorage.getItem('goodalarm_user');
    if (!userData) {
      navigate('/');
      return;
    }
    const parsed = JSON.parse(userData);
    setUser(parsed);
    setGasUrlInput(getBaseUrl());
    loadData(parsed.userId);
    checkGasVersion();

    autoRefreshTimer.current = setInterval(() => {
      loadLogs(parsed.userId);
    }, 60 * 1000);

    return () => {
      if (autoRefreshTimer.current) clearInterval(autoRefreshTimer.current);
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, [navigate, loadData, loadLogs, checkGasVersion]);

  useEffect(() => {
    if (location.state?.toast) {
      showMessage(location.state.toast.type || 'success', location.state.toast.text);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.state, navigate, showMessage]);

  const todayStr = getTodayKst();

  const stats = useMemo(() => {
    let activeCount = 0;
    let pausedCount = 0;
    let expiredCount = 0;
    let totalApplicants = 0;

    configs.forEach((conf) => {
      const st = getProgramStatus(conf, todayStr);
      if (st.key === 'paused') pausedCount++;
      else if (st.key === 'expired') expiredCount++;
      else activeCount++;
      totalApplicants += Number(conf.applicantCount ?? Math.max(0, (conf.lastCheckedRow || 0) - 1));
    });

    const successLogs = logs.filter((l) => l.message.includes('성공')).length;
    const errorLogs = logs.filter((l) => l.message.includes('실패') || l.message.includes('오류')).length;

    return {
      totalPrograms: configs.length,
      activeCount,
      pausedCount,
      expiredCount,
      totalApplicants,
      successLogs,
      errorLogs,
    };
  }, [configs, logs, todayStr]);

  // 최초 로드 시 운영 중 프로그램은 없고 만료/일시정지 프로그램만 있다면 자동으로 '전체' 탭 표시
  useEffect(() => {
    if (!tabInitialized && configs.length > 0) {
      if (stats.activeCount === 0) {
        setStatusTab('all');
      }
      setTabInitialized(true);
    }
  }, [configs.length, stats.activeCount, tabInitialized]);

  const saveGasUrl = async () => {
    if (!gasUrlInput.trim().includes('script.google.com')) {
      showMessage('error', '올바른 GAS 웹 앱 URL(script.google.com/.../exec)을 입력해주세요.');
      return;
    }
    setBaseUrl(gasUrlInput.trim());
    setUrlSaved(true);
    showMessage('success', '✅ GAS 연결 URL이 저장되었습니다. 서버 상태를 확인합니다...');
    await checkGasVersion();
    if (user) await loadData(user.userId);
    setTimeout(() => setUrlSaved(false), 2000);
  };

  const handleSyncAllTriggers = async () => {
    setSyncingTriggers(true);
    try {
      const res = await syncAllTriggersApi();
      showMessage(res?.success ? 'success' : 'error', res?.message || '트리거 동기화 실패 (GAS v6.1 배포가 필요합니다)');
      if (res?.success && user) {
        await checkGasVersion();
        await loadData(user.userId);
      }
    } catch {
      showMessage('error', '트리거 동기화 중 오류가 발생했습니다.');
    } finally {
      setSyncingTriggers(false);
    }
  };

  const handleTestWebhook = async (conf) => {
    setTestLoading((prev) => ({ ...prev, [conf.configId]: true }));
    try {
      const res = await testWebhookApi(user.userId, conf.configId);
      if (!res || (typeof res === 'object' && Object.keys(res).length === 0)) {
        setGasOutdated(true);
        showMessage('error', '⚠️ GAS 연결 응답이 없습니다. 우측 상단 [GAS 설정]에서 연결을 확인해주세요.');
      } else {
        showMessage(res?.success ? 'success' : 'error', res?.message || '오류 발생');
        if (res?.success) loadLogs(user.userId);
      }
    } catch {
      showMessage('error', '서버 통신 오류');
    } finally {
      setTestLoading((prev) => ({ ...prev, [conf.configId]: false }));
    }
  };

  const handleToggleStatus = async (conf) => {
    const nextActive = conf.isActive === false;
    setToggleLoading((prev) => ({ ...prev, [conf.configId]: true }));
    try {
      const res = await toggleConfigStatusApi(user.userId, conf.configId, nextActive);
      if (res?.success) {
        setConfigs((prev) =>
          prev.map((item) => (item.configId === conf.configId ? { ...item, isActive: nextActive } : item))
        );
        showMessage('success', res.message);
        loadLogs(user.userId);
      } else {
        showMessage('error', res?.message || '상태 변경은 GAS v6.1 배포 후 사용할 수 있습니다.');
      }
    } catch {
      showMessage('error', '서버 통신 오류');
    } finally {
      setToggleLoading((prev) => ({ ...prev, [conf.configId]: false }));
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

  const requestDeleteConfig = (conf) => {
    setTargetToDelete(conf);
    setIsDeleteModalOpen(true);
  };

  const deleteConfig = async () => {
    if (!targetToDelete || !user) return;
    setIsDeleteModalOpen(false);
    setLoading(true);
    try {
      const res = await deleteConfigApi(user.userId, targetToDelete.configId);
      showMessage(res?.success ? 'success' : 'error', res?.message || '삭제 실패');
      if (res?.success) {
        deleteLocalProgramMeta(targetToDelete.configId, targetToDelete.sheetUrl);
        loadData(user.userId);
      }
    } catch {
      showMessage('error', '서버 통신 오류');
    } finally {
      setLoading(false);
    }
  };

  const logout = () => {
    localStorage.removeItem('goodalarm_user');
    navigate('/');
  };

  const filteredConfigs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return configs.filter((conf) => {
      const st = getProgramStatus(conf, todayStr);
      if (statusTab === 'active' && (st.key === 'paused' || st.key === 'expired')) return false;
      if (statusTab === 'paused' && st.key !== 'paused') return false;
      if (statusTab === 'expired' && st.key !== 'expired') return false;

      const cat = conf.category || '프로그램';
      if (categoryFilter !== '전체' && cat !== categoryFilter) return false;

      if (q) {
        const haystack = `${conf.name || ''} ${conf.manager || ''} ${conf.description || ''} ${cat} ${conf.sheetName || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [configs, statusTab, categoryFilter, searchQuery, todayStr]);

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (logFilter === 'success') return log.message.includes('성공');
      if (logFilter === 'error') return log.message.includes('실패') || log.message.includes('오류');
      return true;
    });
  }, [logs, logFilter]);

  if (!user) return null;

  return (
    <>
      {/* ── 토스트 메시지 (뷰포트 고정) ── */}
      {message.text && (
        <div className={`toast-banner ${message.type === 'error' ? 'toast-error' : 'toast-success'}`}>
          {message.text}
        </div>
      )}

      <div className="container animate-fade-in">
        {/* ── 헤더 ── */}
        <header className="glass-panel" style={{
          display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center',
          gap: '1rem', marginBottom: '1.5rem', padding: '1.25rem 1.75rem'
        }}>
          <div>
            <h1 style={{ fontSize: '1.45rem', margin: 0, color: 'var(--primary)' }}>Good Alarm · 프로그램 통합 관리</h1>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.88rem' }}>
              환영합니다, <strong>{user.team} {user.name}</strong>님 · 교육·프로그램·행사별로 응답 스프레드시트를 등록해 독립 알람을 운영하세요.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button onClick={() => navigate('/config')} className="btn">
              <Plus size={17} /> 새 프로그램 만들기
            </button>
            <button
              onClick={() => setIsGasModalOpen(true)}
              className="btn btn-secondary"
              title="중앙 GAS 백엔드 연결 설정"
              style={{ position: 'relative' }}
            >
              <Settings size={15} />
              <span>시스템 연결</span>
              <span
                style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: gasOutdated ? '#F59E0B' : '#10B981',
                  display: 'inline-block',
                }}
              />
            </button>
            <button onClick={logout} className="btn btn-secondary">
              <LogOut size={16} /> 로그아웃
            </button>
          </div>
        </header>

        {/* ── KPI 요약 카드 ── */}
        <section className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-icon" style={{ background: '#EEF2FF', color: '#4F46E5' }}>
              <FolderKanban size={22} />
            </div>
            <div>
              <div className="kpi-value">{stats.totalPrograms}</div>
              <div className="kpi-label">전체 프로그램</div>
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-icon" style={{ background: '#ECFDF5', color: '#059669' }}>
              <Zap size={22} />
            </div>
            <div>
              <div className="kpi-value">{stats.activeCount}</div>
              <div className="kpi-label">운영 중 · 독립 알람</div>
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-icon" style={{ background: '#FFF7ED', color: '#EA580C' }}>
              <Users size={22} />
            </div>
            <div>
              <div className="kpi-value">{stats.totalApplicants.toLocaleString()}명</div>
              <div className="kpi-label">누적 신청자 수</div>
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-icon" style={{ background: stats.errorLogs > 0 ? '#FEF2F2' : '#F0FDF4', color: stats.errorLogs > 0 ? '#DC2626' : '#16A34A' }}>
              <CheckCircle2 size={22} />
            </div>
            <div>
              <div className="kpi-value">
                {stats.successLogs}
                {stats.errorLogs > 0 && (
                  <span style={{ fontSize: '0.9rem', color: '#DC2626', marginLeft: '0.35rem' }}>
                    (오류 {stats.errorLogs})
                  </span>
                )}
              </div>
              <div className="kpi-label">최근 알람 발송 성공</div>
            </div>
          </div>
        </section>

        {/* ── 메인 2컬럼 그리드 ── */}
        <div className="dashboard-grid">
          {/* ── 좌측: 프로그램 / 교육 / 행사 목록 ── */}
          <section className="glass-panel" style={{ display: 'flex', flexDirection: 'column', minHeight: '620px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <FolderKanban color="var(--primary)" size={22} />
                <h2 style={{ margin: 0 }}>교육 · 프로그램 · 행사 목록</h2>
              </div>
              <button onClick={() => navigate('/config')} className="btn btn-sm">
                <Plus size={15} /> 프로그램 생성
              </button>
            </div>

            {/* 검색 & 카테고리 필터 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem', marginBottom: '0.9rem' }}>
              <div style={{ position: 'relative' }}>
                <Search size={16} color="var(--text-muted)" style={{ position: 'absolute', left: '0.85rem', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  type="text"
                  className="input-field"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="프로그램명, 담당자, 시트명, 설명으로 검색..."
                  style={{ paddingLeft: '2.4rem', paddingTop: '0.58rem', paddingBottom: '0.58rem', fontSize: '0.88rem' }}
                />
              </div>

              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                {['전체', ...PROGRAM_CATEGORIES.map((c) => c.id)].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`filter-chip ${categoryFilter === cat ? 'active' : ''}`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* 상태 탭 */}
            <div className="tab-bar">
              {[
                { key: 'active', label: '운영 중', count: stats.activeCount },
                { key: 'paused', label: '일시정지', count: stats.pausedCount },
                { key: 'expired', label: '기간만료', count: stats.expiredCount },
                { key: 'all', label: '전체', count: stats.totalPrograms },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusTab(tab.key)}
                  className={`tab-btn ${statusTab === tab.key ? 'active' : ''}`}
                >
                  {tab.label}
                  <span className="tab-count">{tab.count}</span>
                </button>
              ))}
            </div>

            {/* 프로그램 카드 리스트 */}
            <div style={{ flex: 1, overflowY: 'auto', maxHeight: '640px', paddingRight: '0.25rem' }}>
              {loading && configs.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '3.5rem 1rem', color: 'var(--text-muted)' }}>
                  <RefreshCw size={28} className="spin-icon" style={{ marginBottom: '0.75rem', opacity: 0.6 }} />
                  <p>프로그램 목록을 불러오는 중...</p>
                </div>
              ) : filteredConfigs.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '3.5rem 1rem', color: 'var(--text-muted)' }}>
                  <FolderKanban size={44} style={{ opacity: 0.2, marginBottom: '0.75rem' }} />
                  <p style={{ marginBottom: '1rem' }}>
                    {configs.length === 0
                      ? '아직 생성된 교육·프로그램이 없습니다. 각 설문 응답 시트를 등록해 독립 알람을 시작해보세요!'
                      : '선택한 조건에 해당하는 프로그램이 없습니다.'}
                  </p>
                  <button onClick={() => navigate('/config')} className="btn btn-sm">
                    <Plus size={15} /> 새 프로그램 만들기
                  </button>
                </div>
              ) : (
                <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                  {filteredConfigs.map((conf) => {
                    const catMeta = getCategoryMeta(conf.category);
                    const statusMeta = getProgramStatus(conf, todayStr);
                    const applicantCount = Number(conf.applicantCount ?? Math.max(0, (conf.lastCheckedRow || 0) - 1));
                    const capacity = Number(conf.capacity) || 0;
                    const pct = getCapacityPercentage(applicantCount, capacity);
                    const barColor = pct >= 100 ? '#DC2626' : pct >= 80 ? '#D97706' : '#4F46E5';
                    const isMuted = statusMeta.key === 'expired' || statusMeta.key === 'paused';

                    return (
                      <li key={conf.configId} className={`program-card ${isMuted ? 'muted' : ''}`}>
                        {/* 상단 배지 + 수정/삭제 */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', marginBottom: '0.6rem' }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
                            <span className="pill" style={{ background: catMeta.bg, color: catMeta.color, borderColor: catMeta.border }}>
                              {catMeta.label}
                            </span>
                            <span className="pill" style={{ background: statusMeta.bg, color: statusMeta.color, borderColor: statusMeta.border }}>
                              {statusMeta.label}
                            </span>
                            {conf.sheetName && (
                              <span className="pill" style={{ background: '#F8FAFC', color: '#475569', borderColor: '#E2E8F0' }}>
                                <FileSpreadsheet size={11} /> {conf.sheetName}
                              </span>
                            )}
                            {conf.pendingCount > 0 && (
                              <span className="pill" style={{ background: '#FEF3C7', color: '#B45309', borderColor: '#FCD34D' }}>
                                미발송 {conf.pendingCount}건
                              </span>
                            )}
                            {conf.sheetError && (
                              <span className="pill" style={{ background: '#FEE2E2', color: '#B91C1C', borderColor: '#FECACA' }} title={conf.sheetError}>
                                시트 권한 확인
                              </span>
                            )}
                          </div>

                          <div style={{ display: 'flex', gap: '0.35rem', flexShrink: 0 }}>
                            <button
                              onClick={() => navigate('/config', { state: { config: conf } })}
                              className="btn btn-secondary btn-icon"
                              title="설정 수정"
                            >
                              <Edit2 size={14} color="var(--primary)" />
                            </button>
                            <button
                              onClick={() => requestDeleteConfig(conf)}
                              className="btn btn-secondary btn-icon"
                              title="삭제"
                            >
                              <Trash2 size={14} color="#DC2626" />
                            </button>
                          </div>
                        </div>

                        {/* 제목 + 설명 */}
                        <div
                          onClick={() => navigate(`/program/${conf.configId}`, { state: { config: conf } })}
                          style={{ cursor: 'pointer', marginBottom: '0.7rem' }}
                        >
                          <h3 style={{ fontSize: '1.08rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.25rem' }}>
                            {conf.name}
                          </h3>
                          {conf.description && (
                            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', margin: 0, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                              {conf.description}
                            </p>
                          )}
                        </div>

                        {/* 신청 현황 & 정원 프로그레스바 */}
                        <div style={{
                          background: '#F8FAFC', border: '1px solid #E2E8F0',
                          borderRadius: '10px', padding: '0.65rem 0.85rem', marginBottom: '0.75rem'
                        }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem', marginBottom: capacity > 0 ? '0.4rem' : 0 }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                              <Users size={14} color="var(--primary)" />
                              신청 현황
                            </span>
                            <span style={{ fontWeight: 700, color: capacity > 0 && applicantCount >= capacity ? '#DC2626' : 'var(--text-main)' }}>
                              {capacity > 0
                                ? `${applicantCount} / ${capacity}명 (${pct}%)`
                                : `${applicantCount}명 신청 · 정원 무제한`}
                            </span>
                          </div>
                          {capacity > 0 && (
                            <div className="progress-track">
                              <div className="progress-fill" style={{ width: `${pct}%`, background: barColor }} />
                            </div>
                          )}
                        </div>

                        {/* 메타 정보 */}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem 1.1rem', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.85rem' }}>
                          {conf.manager && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                              <UserCheck size={13} /> 담당: {conf.manager}
                            </span>
                          )}
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                            <Calendar size={13} /> {formatPeriodLabel(conf.startDate, conf.endDate)}
                          </span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                            <Bell size={13} /> {conf.weekdaysOnly ? '평일 전용 (월 9시 취합)' : '상시 알림'}
                          </span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: conf.isActive !== false ? '#059669' : '#B45309', fontWeight: 600 }}>
                            <Zap size={13} /> {conf.isActive !== false ? '독립 즉시 알람 + 1분 폴링' : '알람 일시정지됨'}
                          </span>
                        </div>

                        {/* 하단 액션 바 */}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                          <button
                            onClick={() => navigate(`/program/${conf.configId}`, { state: { config: conf } })}
                            className="btn btn-sm"
                            style={{ flex: '1 1 130px' }}
                          >
                            개별 관리 <ArrowRight size={14} />
                          </button>
                          <button
                            onClick={() => handleToggleStatus(conf)}
                            disabled={!!toggleLoading[conf.configId]}
                            className={`btn btn-sm ${conf.isActive !== false ? 'btn-warning' : 'btn-success'}`}
                            title={conf.isActive !== false ? '알람 일시정지' : '알람 재개'}
                          >
                            {toggleLoading[conf.configId]
                              ? <RefreshCw size={13} className="spin-icon" />
                              : conf.isActive !== false
                                ? <><Pause size={13} /> 일시정지</>
                                : <><Play size={13} /> 재개</>}
                          </button>
                          <button
                            onClick={() => handleTestWebhook(conf)}
                            disabled={!!testLoading[conf.configId]}
                            className="btn btn-secondary btn-sm"
                            title="구글 챗 웹훅 테스트"
                          >
                            {testLoading[conf.configId]
                              ? <><RefreshCw size={13} className="spin-icon" /> 발송중</>
                              : <><Wifi size={13} /> 테스트</>}
                          </button>
                          {conf.formUrl && (
                            <button
                              onClick={() => handleCopyText(conf.formUrl, '구글 설문 신청 링크가')}
                              className="btn btn-secondary btn-sm"
                              title="구글 설문지 링크 복사"
                            >
                              <Link2 size={13} /> 설문 복사
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          {/* ── 우측: 최근 알람 발송 기록 ── */}
          <section className="glass-panel" style={{ display: 'flex', flexDirection: 'column', minHeight: '620px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '0.85rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Activity color="var(--primary)" size={22} />
                <h2 style={{ margin: 0 }}>최근 알람 기록</h2>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                {lastRefresh && (
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                    <Clock size={12} />
                    {lastRefresh.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  </span>
                )}
                <button
                  onClick={() => user && loadData(user.userId)}
                  className="btn btn-secondary btn-sm"
                  disabled={loading}
                >
                  <RefreshCw size={13} className={loading ? 'spin-icon' : ''} /> 새로고침
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.9rem' }}>
              <div style={{ display: 'flex', gap: '0.35rem' }}>
                {[
                  { key: 'all', label: `전체 (${logs.length})` },
                  { key: 'success', label: `성공 (${stats.successLogs})` },
                  { key: 'error', label: `오류 (${stats.errorLogs})` },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setLogFilter(f.key)}
                    className={`filter-chip ${logFilter === f.key ? 'active' : ''}`}
                    style={{ padding: '0.25rem 0.65rem', fontSize: '0.76rem' }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                <RefreshCw size={11} /> 1분 자동 갱신
              </span>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', maxHeight: '640px', paddingRight: '0.25rem' }}>
              {loading && logs.length === 0 ? (
                <p style={{ textAlign: 'center', marginTop: '2.5rem' }}>기록을 불러오는 중...</p>
              ) : filteredLogs.length === 0 ? (
                <div style={{ textAlign: 'center', marginTop: '3.5rem', color: 'var(--text-muted)' }}>
                  <Bell size={44} style={{ margin: '0 auto 0.9rem', opacity: 0.2 }} />
                  <p>표시할 알람 기록이 없습니다.</p>
                </div>
              ) : (
                <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {filteredLogs.map((log, idx) => {
                    const isSuccess = log.message.includes('성공');
                    const isError = log.message.includes('실패') || log.message.includes('오류');
                    return (
                      <li
                        key={`${log.timestamp}-${idx}`}
                        style={{
                          padding: '0.85rem 0.95rem',
                          background: isSuccess ? 'rgba(209,250,229,0.52)' : isError ? 'rgba(254,226,226,0.55)' : 'rgba(255,255,255,0.65)',
                          border: `1px solid ${isSuccess ? '#A7F3D0' : isError ? '#FECACA' : 'var(--border-subtle)'}`,
                          borderRadius: '10px',
                        }}
                      >
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
                          {new Date(log.timestamp).toLocaleString('ko-KR')}
                        </div>
                        <div style={{ fontSize: '0.86rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.5, color: isError ? '#B91C1C' : 'var(--text-main)' }}>
                          {log.message}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* ── 시스템 연결 설정 모달 (GAS 백엔드 관리 전용) ── */}
      {isGasModalOpen && (
        <div className="modal-backdrop" onClick={() => setIsGasModalOpen(false)}>
          <div
            className="glass-panel animate-fade-in"
            style={{ width: '580px', maxWidth: '100%', background: 'white', maxHeight: '90vh', overflowY: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '0.75rem', borderBottom: '1px solid var(--border-subtle)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Settings size={20} color="var(--primary)" />
                <h2 style={{ margin: 0, fontSize: '1.15rem' }}>시스템 백엔드 연결 설정 (GAS)</h2>
              </div>
              <button onClick={() => setIsGasModalOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }} aria-label="닫기">
                <X size={20} />
              </button>
            </div>

            <div style={{
              background: '#EEF2FF', border: '1px solid #C7D2FE', borderRadius: '10px',
              padding: '0.85rem 1rem', marginBottom: '1rem', fontSize: '0.84rem', color: '#3730A3', lineHeight: 1.55
            }}>
              <strong>안내:</strong> 여기는 전체 시스템을 구동하는 중앙 Google Apps Script 서버 주소(최초 1회 설정)입니다.
              개별 교육·프로그램·행사 알람은 메인 화면의 <strong>「프로그램 생성」</strong>에서 각 설문의 <strong>구글 스프레드시트 URL</strong>만 입력하면 독립적으로 자동 연동됩니다.
            </div>

            {/* 연결 상태 */}
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem',
              padding: '0.75rem 0.95rem', borderRadius: '10px', marginBottom: '1rem',
              background: gasOutdated ? '#FFFBEB' : '#ECFDF5',
              border: `1px solid ${gasOutdated ? '#FDE68A' : '#A7F3D0'}`,
              fontSize: '0.85rem',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: gasOutdated ? '#92400E' : '#065F46' }}>
                {gasOutdated ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
                {gasOutdated
                  ? `백엔드 업데이트 권장 (권장 v${(GAS_REQUIRED_VERSION / 10).toFixed(1)}${gasVersion ? ` / 현재 v${(gasVersion / 10).toFixed(1)}` : ''})`
                  : `정상 연결됨 (Backend v${(gasVersion / 10).toFixed(1)})`}
              </div>
              <button onClick={handleSyncAllTriggers} disabled={syncingTriggers} className="btn btn-secondary btn-sm">
                <RefreshCw size={13} className={syncingTriggers ? 'spin-icon' : ''} />
                {syncingTriggers ? '동기화 중...' : '전체 트리거 동기화'}
              </button>
            </div>

            {/* 서비스 계정 공유 안내 */}
            {serviceEmail && (
              <div style={{
                padding: '0.8rem 0.95rem', borderRadius: '10px', background: '#F8FAFC',
                border: '1px solid var(--border-subtle)', marginBottom: '1rem', fontSize: '0.83rem'
              }}>
                <div style={{ fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.3rem' }}>
                  시트 공유용 백엔드 구글 계정
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <code style={{ background: 'white', border: '1px solid #E2E8F0', padding: '0.25rem 0.55rem', borderRadius: '6px', color: 'var(--primary)' }}>
                    {serviceEmail}
                  </code>
                  <button onClick={() => handleCopyText(serviceEmail, '백엔드 계정이')} className="btn btn-secondary btn-sm">
                    <Copy size={12} /> 이메일 복사
                  </button>
                </div>
                <p style={{ margin: '0.4rem 0 0', fontSize: '0.78rem' }}>
                  다른 계정에서 만든 구글 폼 응답 시트는 위 계정에 <strong>편집자</strong> 권한을 공유하면 독립 알람이 정상 작동합니다.
                </p>
              </div>
            )}

            {/* GAS 웹 앱 URL 입력 */}
            <div className="input-group">
              <label htmlFor="modalGasUrl">GAS 웹 앱 배포 URL (<code>/exec</code>)</label>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <input
                  id="modalGasUrl"
                  type="text"
                  value={gasUrlInput}
                  onChange={(e) => { setGasUrlInput(e.target.value); setUrlSaved(false); }}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="input-field"
                  style={{ flex: 1, minWidth: '220px', fontSize: '0.82rem' }}
                />
                <button onClick={saveGasUrl} className="btn" style={{ background: urlSaved ? '#059669' : 'var(--primary)' }}>
                  {urlSaved ? <><Check size={15} /> 저장됨</> : '저장 및 확인'}
                </button>
              </div>
            </div>

            {gasOutdated && (
              <div style={{
                background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '10px',
                padding: '0.9rem 1rem', fontSize: '0.82rem', color: '#78350F', lineHeight: 1.8
              }}>
                <strong style={{ display: 'block', marginBottom: '0.3rem', color: '#92400E' }}>
                  관리자용 백엔드 v{(GAS_REQUIRED_VERSION / 10).toFixed(1)} 업그레이드 절차 (1회)
                </strong>
                <div>① GAS 편집기에 최신 <code>gas_backend/Code.gs</code> 붙여넣기 → <code>Ctrl+S</code> 저장</div>
                <div>② <strong>배포 → 배포 관리 → ✏️ → 새 버전</strong> 선택</div>
                <div>③ <strong>다음 사용자 인증 정보로 실행: <u>나</u></strong> / <strong>액세스 권한: <u>모든 사용자</u></strong> 선택 후 <strong>배포</strong><br />
                  <span style={{ color: '#B91C1C', fontWeight: 600 }}>※ &quot;웹 앱을 액세스하는 사용자&quot;나 &quot;Google 계정이 있는 모든 사용자&quot;를 선택하면 연결이 차단됩니다!</span>
                </div>
                <div>④ 복사한 웹 앱 URL(<code>/exec</code>)을 위에 저장 후 <strong>「전체 트리거 동기화」</strong> 클릭</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── 삭제 확인 모달 (뷰포트 고정) ── */}
      {isDeleteModalOpen && targetToDelete && (
        <div className="modal-backdrop">
          <div className="glass-panel animate-fade-in" style={{ width: '420px', maxWidth: '100%', textAlign: 'center', background: 'white' }}>
            <Trash2 size={44} color="#DC2626" style={{ marginBottom: '0.85rem' }} />
            <h2 style={{ marginBottom: '0.5rem' }}>프로그램을 삭제하시겠습니까?</h2>
            <p style={{ marginBottom: '1.75rem', fontSize: '0.92rem' }}>
              <strong>{targetToDelete.name}</strong> 프로그램 및 연결된 자동 알람 설정이 삭제됩니다.<br />
              <span style={{ fontSize: '0.82rem' }}>(구글 스프레드시트 원본 데이터는 삭제되지 않습니다.)</span>
            </p>
            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button onClick={() => setIsDeleteModalOpen(false)} className="btn btn-secondary" style={{ flex: 1 }}>취소</button>
              <button onClick={deleteConfig} className="btn btn-danger" style={{ flex: 1 }}>삭제하기</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
