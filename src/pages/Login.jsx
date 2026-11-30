import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { loginApi, registerApi, checkGasVersionApi, getBaseUrl, setBaseUrl, GAS_REQUIRED_VERSION } from '../services/api';
import { LogIn, UserPlus, Settings, Check, BellRing } from 'lucide-react';

export default function Login() {
  const [isLogin, setIsLogin] = useState(true);
  const [formData, setFormData] = useState({ name: '', team: '', password: '' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // GAS URL 설정 패널
  const [showUrlPanel, setShowUrlPanel] = useState(false);
  const [gasUrlInput, setGasUrlInput] = useState('');
  const [urlSaved, setUrlSaved] = useState(false);
  const [versionStatus, setVersionStatus] = useState('');

  const navigate = useNavigate();

  useEffect(() => {
    if (localStorage.getItem('goodalarm_user')) navigate('/dashboard');
    setGasUrlInput(getBaseUrl());
  }, [navigate]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    if (name === 'password' && value.length > 4) return;
    if (name === 'password' && !/^\d*$/.test(value)) return;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanName = formData.name.trim();
    const cleanTeam = formData.team.trim();
    if (!cleanName || !cleanTeam || formData.password.length !== 4) {
      setError('모든 필드를 올바르게 입력해주세요 (비밀번호 숫자 4자리).');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const response = isLogin
        ? await loginApi(cleanName, cleanTeam, formData.password)
        : await registerApi(cleanName, cleanTeam, formData.password);

      if (response && response.success) {
        localStorage.setItem('goodalarm_user', JSON.stringify({
          userId: response.userId,
          name: response.name,
          team: response.team,
        }));
        navigate('/dashboard');
      } else {
        setError(response?.message || '오류가 발생했습니다.');
      }
    } catch {
      setError('서버 연결에 실패했습니다.');
    } finally {
      setLoading(false);
    }
  };

  const saveGasUrl = async () => {
    if (!gasUrlInput.trim().includes('script.google.com')) {
      setError('올바른 GAS URL을 입력해주세요. (script.google.com 포함)');
      return;
    }
    setBaseUrl(gasUrlInput.trim());
    setUrlSaved(true);
    setError('');
    setVersionStatus('연결 확인 중...');
    try {
      const res = await checkGasVersionApi();
      if (res?.success && res.version) {
        setVersionStatus(
          res.version >= GAS_REQUIRED_VERSION
            ? `✅ 연결 정상 (Backend v${(res.version / 10).toFixed(1)})`
            : `⚠️ 구버전 연결됨 (v${(res.version / 10).toFixed(1)} · v${(GAS_REQUIRED_VERSION / 10).toFixed(1)} 권장)`
        );
      } else {
        setVersionStatus('⚠️ 응답을 확인할 수 없습니다. URL과 배포 권한을 확인하세요.');
      }
    } catch {
      setVersionStatus('⚠️ 서버 연결 확인 실패');
    }
    setTimeout(() => setUrlSaved(false), 3000);
  };

  return (
    <div className="flex-center min-h-screen" style={{ padding: '1.5rem' }}>
      <div className="glass-panel animate-fade-in" style={{ width: '440px', maxWidth: '100%' }}>
        <div style={{ textAlign: 'center', marginBottom: '1.75rem' }}>
          <div style={{
            width: '54px', height: '54px', borderRadius: '14px',
            background: 'var(--primary-soft)', color: 'var(--primary)',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            marginBottom: '0.85rem'
          }}>
            <BellRing size={28} />
          </div>
          <h1 style={{ color: 'var(--primary)', marginBottom: '0.25rem' }}>Good Alarm</h1>
          <p style={{ fontSize: '0.9rem' }}>강동어울림복지관 · 프로그램 신청자 자동 알람 시스템</p>
        </div>

        {error && (
          <div style={{
            background: '#FEE2E2', color: '#B91C1C', padding: '0.75rem 0.9rem',
            borderRadius: '8px', marginBottom: '1rem', fontSize: '0.86rem', fontWeight: 600
          }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="input-group">
            <label htmlFor="name">이름</label>
            <input
              type="text"
              id="name"
              name="name"
              className="input-field"
              placeholder="홍길동"
              value={formData.name}
              onChange={handleChange}
              autoComplete="username"
              required
            />
          </div>
          <div className="input-group">
            <label htmlFor="team">팀명</label>
            <input
              type="text"
              id="team"
              name="team"
              className="input-field"
              placeholder="기획팀"
              value={formData.team}
              onChange={handleChange}
              required
            />
          </div>
          <div className="input-group">
            <label htmlFor="password">비밀번호 (숫자 4자리)</label>
            <input
              type="password"
              id="password"
              name="password"
              className="input-field"
              placeholder="1234"
              inputMode="numeric"
              value={formData.password}
              onChange={handleChange}
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              required
            />
          </div>
          <button type="submit" className="btn" style={{ width: '100%', marginTop: '0.5rem', padding: '0.8rem' }} disabled={loading}>
            {loading ? '처리 중...' : isLogin ? <><LogIn size={18} /> 로그인</> : <><UserPlus size={18} /> 회원가입</>}
          </button>
        </form>

        <div style={{ textAlign: 'center', marginTop: '1.25rem', fontSize: '0.88rem' }}>
          <span style={{ color: 'var(--text-muted)' }}>
            {isLogin ? '계정이 없으신가요?' : '이미 계정이 있으신가요?'}
          </span>
          <button
            type="button"
            onClick={() => { setIsLogin(!isLogin); setError(''); }}
            style={{ background: 'none', border: 'none', color: 'var(--primary)', fontWeight: 700, marginLeft: '0.5rem', cursor: 'pointer', fontFamily: 'inherit' }}
          >
            {isLogin ? '회원가입' : '로그인'}
          </button>
        </div>

        {/* ── GAS URL 설정 패널 ── */}
        <div style={{ marginTop: '1.75rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '1rem' }}>
          <button
            type="button"
            onClick={() => setShowUrlPanel(!showUrlPanel)}
            className="btn btn-secondary"
            style={{ width: '100%', fontSize: '0.84rem', padding: '0.55rem 0.9rem', color: 'var(--text-muted)' }}
          >
            <Settings size={15} />
            GAS API URL 설정 {showUrlPanel ? '▲' : '▼'}
          </button>

          {showUrlPanel && (
            <div style={{
              marginTop: '0.85rem', padding: '0.95rem',
              background: 'rgba(255,255,255,0.65)', borderRadius: '10px',
              border: '1px solid var(--border-subtle)'
            }}>
              <p style={{ margin: '0 0 0.55rem', fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: '1.5' }}>
                GAS를 새로 배포했다면 <strong>새 배포 URL</strong>을 붙여넣으세요.<br />
                <span style={{ color: '#B45309' }}>⚠️ URL은 <code>/exec</code>로 끝나야 합니다.</span>
              </p>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'stretch' }}>
                <input
                  type="text"
                  value={gasUrlInput}
                  onChange={(e) => { setGasUrlInput(e.target.value); setUrlSaved(false); }}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="input-field"
                  style={{ flex: 1, fontSize: '0.78rem', padding: '0.5rem 0.65rem' }}
                />
                <button
                  type="button"
                  onClick={saveGasUrl}
                  className="btn btn-sm"
                  style={{
                    minWidth: '72px',
                    background: urlSaved ? '#059669' : 'var(--primary)'
                  }}
                >
                  {urlSaved ? <><Check size={14} /> 저장됨</> : '저장'}
                </button>
              </div>
              {versionStatus && (
                <p style={{ margin: '0.55rem 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {versionStatus}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
