// GAS URL은 localStorage에서 동적으로 읽음 → 배포 URL이 바뀌어도 앱에서 직접 업데이트 가능
const DEFAULT_URL = 'https://script.google.com/macros/s/AKfycbw4yMjgzqtWTzEoYKeIaVZyLLfqDSFh4VjwhTQ3MTDJ6k9nTBrI_DJInDszVRR9OF0buQ/exec';

export const GAS_REQUIRED_VERSION = 62; // v6.2 권장

const META_STORAGE_KEY = 'goodalarm_program_meta_v1';

export const getBaseUrl = () => {
  return localStorage.getItem('goodalarm_gas_url') || DEFAULT_URL;
};

export const setBaseUrl = (url) => {
  if (url && url.trim()) {
    localStorage.setItem('goodalarm_gas_url', url.trim());
  }
};

export const getCachedServiceEmail = () => {
  return localStorage.getItem('goodalarm_service_email') || '';
};

export const setCachedServiceEmail = (email) => {
  if (email && email.trim()) {
    localStorage.setItem('goodalarm_service_email', email.trim());
  }
};

// v5.x 백엔드 연결 중에도 확장 메타데이터를 보존하기 위한 보조 저장소 (v6.x 서버 값이 항상 우선)
const readMetaMap = () => {
  try {
    return JSON.parse(localStorage.getItem(META_STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
};

export const saveLocalProgramMeta = (key, meta) => {
  if (!key) return;
  try {
    const map = readMetaMap();
    map[key] = {
      category: meta.category || '프로그램',
      manager: meta.manager || '',
      capacity: Number(meta.capacity) || 0,
      description: meta.description || '',
      formUrl: meta.formUrl || '',
      customMessage: meta.customMessage || '',
    };
    localStorage.setItem(META_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore storage quota errors */
  }
};

export const deleteLocalProgramMeta = (configId, sheetUrl) => {
  try {
    const map = readMetaMap();
    if (configId) delete map[configId];
    if (sheetUrl) delete map[sheetUrl];
    localStorage.setItem(META_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
};

export const mergeLocalProgramMeta = (configs = []) => {
  const map = readMetaMap();
  return configs.map((conf) => {
    const fallback = map[conf.configId] || map[conf.sheetUrl];
    if (!fallback) return conf;
    return {
      ...conf,
      category: conf.category || fallback.category || '프로그램',
      manager: conf.manager || fallback.manager || '',
      capacity: conf.capacity !== undefined && conf.capacity !== null && conf.capacity !== '' ? conf.capacity : (fallback.capacity || 0),
      description: conf.description || fallback.description || '',
      formUrl: conf.formUrl || fallback.formUrl || '',
      customMessage: conf.customMessage || fallback.customMessage || '',
    };
  });
};

export const apiCall = async (payload) => {
  const BASE_URL = getBaseUrl();
  try {
    const response = await fetch(BASE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    const rawText = await response.text();
    try {
      const parsed = JSON.parse(rawText);
      // 구버전 GAS가 알 수 없는 액션에 빈 객체({})를 반환하는 경우 명시적으로 감지
      if (parsed && typeof parsed === 'object' && Object.keys(parsed).length === 0) {
        return {
          success: false,
          isLegacyGas: true,
          message: '현재 연결된 GAS 백엔드가 구버전이어서 이 기능을 지원하지 않습니다.',
        };
      }
      // 구버전 GAS가 { success: false, error: '...' } 형태로 반환하는 경우 message로 정규화
      if (parsed && typeof parsed === 'object' && !parsed.message && parsed.error) {
        return { ...parsed, message: String(parsed.error) };
      }
      if (parsed?.message && String(parsed.message).includes('알 수 없는 액션')) {
        return { ...parsed, isLegacyGas: true };
      }
      return parsed;
    } catch {
      console.error('Non-JSON API Response:', rawText.slice(0, 200));
      return {
        success: false,
        message: 'GAS 서버 응답 형식이 올바르지 않습니다. GAS 배포 URL(/exec) 및 배포 권한(모든 사용자)을 확인해주세요.',
      };
    }
  } catch (error) {
    console.error('API Call Error:', error, 'URL:', BASE_URL);
    if (error.message === 'Failed to fetch') {
      return {
        success: false,
        message: '서버 연결 실패(CORS 차단). GAS 배포 시 [실행 주체: 나] 및 [액세스 권한: 모든 사용자]("Google 계정이 있는 모든 사용자" 아님)로 설정했는지 확인해주세요.',
      };
    }
    return { success: false, message: '서버 통신 오류가 발생했습니다.' };
  }
};

// 인증
export const loginApi    = (name, team, password) => apiCall({ action: 'login', name, team, password });
export const registerApi = (name, team, password) => apiCall({ action: 'register', name, team, password });

// 프로그램(교육/행사) CRUD & 상태 관리
export const getConfigApi          = (userId)                       => apiCall({ action: 'getConfig', userId });
export const addConfigApi          = (userId, configData)           => apiCall({ action: 'addConfig', userId, ...configData });
export const updateConfigApi       = (userId, configId, configData) => apiCall({ action: 'updateConfig', userId, configId, ...configData });
export const deleteConfigApi       = (userId, configId)             => apiCall({ action: 'deleteConfig', userId, configId });
export const toggleConfigStatusApi = (userId, configId, isActive)   => apiCall({ action: 'toggleConfigStatus', userId, configId, isActive });

// 개별 프로그램 신청자 & 동기화 & 연동 검증
export const verifySheetApi       = (sheetUrl)                            => apiCall({ action: 'verifySheet', sheetUrl });
export const testWebhookDirectApi = (payload)                             => apiCall({ action: 'testWebhookDirect', ...payload });
export const syncAllTriggersApi   = ()                                    => apiCall({ action: 'syncAllTriggers' });
export const getApplicantsApi     = (userId, configId)                    => apiCall({ action: 'getApplicants', userId, configId });
export const syncProgramApi       = (userId, configId, sendUnsent = true) => apiCall({ action: 'syncProgram', userId, configId, sendUnsent });
export const resendApplicantApi   = (userId, configId, rowNumber)         => apiCall({ action: 'resendApplicant', userId, configId, rowNumber });

// 로그 & 웹훅 테스트 & 버전 체크
export const getLogsApi         = (userId, configId = '') => apiCall({ action: 'getLogs', userId, configId });
export const testWebhookApi     = (userId, configId)      => apiCall({ action: 'testWebhook', userId, configId });
export const checkGasVersionApi = ()                      => apiCall({ action: 'checkVersion' });
