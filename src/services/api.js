// 기본 인증/목록용 중앙 GAS URL (개별 프로그램에 독립 GAS URL이 지정되면 해당 프로그램은 자체 GAS URL로 독립 실행됨)
const DEFAULT_URL = 'https://script.google.com/macros/s/AKfycbw4yMjgzqtWTzEoYKeIaVZyLLfqDSFh4VjwhTQ3MTDJ6k9nTBrI_DJInDszVRR9OF0buQ/exec';

export const GAS_REQUIRED_VERSION = 63; // v6.3 권장

const META_STORAGE_KEY = 'goodalarm_program_meta_v1';
const LOCAL_PROGRAMS_KEY = 'goodalarm_local_programs_v1';

export const getBaseUrl = () => {
  return localStorage.getItem('goodalarm_gas_url') || DEFAULT_URL;
};

export const setBaseUrl = (url) => {
  if (url && url.trim()) {
    localStorage.setItem('goodalarm_gas_url', url.trim());
  }
};

export const isIndependentGasUrl = (gasUrl) => {
  const clean = String(gasUrl || '').trim();
  if (!clean) return false;
  return clean !== getBaseUrl().trim();
};

export const resolveProgramGasUrl = (gasUrl) => {
  const clean = String(gasUrl || '').trim();
  return clean || getBaseUrl();
};

export const getCachedServiceEmail = () => {
  return localStorage.getItem('goodalarm_service_email') || '';
};

export const setCachedServiceEmail = (email) => {
  if (email && email.trim()) {
    localStorage.setItem('goodalarm_service_email', email.trim());
  }
};

// ── 확장 메타데이터 및 독립 GAS 프로그램 보조 저장소 ──
const readJsonMap = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}');
  } catch {
    return {};
  }
};

const writeJsonMap = (key, data) => {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    /* ignore storage quota errors */
  }
};

export const saveLocalProgramMeta = (key, meta) => {
  if (!key) return;
  const map = readJsonMap(META_STORAGE_KEY);
  map[key] = {
    category: meta.category || '프로그램',
    manager: meta.manager || '',
    capacity: Number(meta.capacity) || 0,
    description: meta.description || '',
    formUrl: meta.formUrl || '',
    customMessage: meta.customMessage || '',
    gasUrl: String(meta.gasUrl || '').trim(),
  };
  writeJsonMap(META_STORAGE_KEY, map);
};

export const deleteLocalProgramMeta = (configId, sheetUrl) => {
  const map = readJsonMap(META_STORAGE_KEY);
  if (configId) delete map[configId];
  if (sheetUrl) delete map[sheetUrl];
  writeJsonMap(META_STORAGE_KEY, map);
};

export const mergeLocalProgramMeta = (configs = []) => {
  const map = readJsonMap(META_STORAGE_KEY);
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
      gasUrl: conf.gasUrl || fallback.gasUrl || '',
    };
  });
};

export const getLocalPrograms = (userId) => {
  const all = readJsonMap(LOCAL_PROGRAMS_KEY);
  return Array.isArray(all[userId]) ? all[userId] : [];
};

export const saveLocalProgram = (userId, program) => {
  if (!userId || !program?.configId) return;
  const all = readJsonMap(LOCAL_PROGRAMS_KEY);
  const list = Array.isArray(all[userId]) ? all[userId] : [];
  const idx = list.findIndex((p) => p.configId === program.configId);
  if (idx >= 0) list[idx] = { ...list[idx], ...program };
  else list.push(program);
  all[userId] = list;
  writeJsonMap(LOCAL_PROGRAMS_KEY, all);
};

export const removeLocalProgram = (userId, configId) => {
  if (!userId || !configId) return;
  const all = readJsonMap(LOCAL_PROGRAMS_KEY);
  const list = Array.isArray(all[userId]) ? all[userId] : [];
  all[userId] = list.filter((p) => p.configId !== configId);
  writeJsonMap(LOCAL_PROGRAMS_KEY, all);
};

// ── 기본 Fetch 래퍼 (프로그램별 targetGasUrl 지원) ──
export const apiCall = async (payload, targetGasUrl = '') => {
  const endpoint = resolveProgramGasUrl(targetGasUrl);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    const rawText = await response.text();
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object' && Object.keys(parsed).length === 0) {
        return {
          success: false,
          isLegacyGas: true,
          message: '연결된 GAS 백엔드가 구버전이어서 이 기능을 지원하지 않습니다.',
        };
      }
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
        message: 'GAS 서버 응답 형식이 올바르지 않습니다. GAS 배포 URL(/exec) 및 배포 권한(실행 주체: 나 / 액세스: 모든 사용자)을 확인해주세요.',
      };
    }
  } catch (error) {
    console.error('API Call Error:', error, 'URL:', endpoint);
    if (error.message === 'Failed to fetch') {
      return {
        success: false,
        message: '서버 연결 실패(CORS 차단). GAS 배포 시 [실행 주체: 나] 및 [액세스 권한: 모든 사용자]("Google 계정이 있는 모든 사용자" 아님)로 설정했는지 확인해주세요.',
      };
    }
    return { success: false, message: '서버 통신 오류가 발생했습니다.' };
  }
};

// ── 인증 (중앙 GAS) ──
export const loginApi    = (name, team, password) => apiCall({ action: 'login', name, team, password });
export const registerApi = (name, team, password) => apiCall({ action: 'register', name, team, password });

// ── 저수준 프로그램 API (targetGasUrl 지정 가능) ──
export const getConfigApi          = (userId, gasUrl = '')                         => apiCall({ action: 'getConfig', userId }, gasUrl);
export const addConfigApi          = (userId, configData, gasUrl = '')             => apiCall({ action: 'addConfig', userId, ...configData }, gasUrl);
export const updateConfigApi       = (userId, configId, configData, gasUrl = '')   => apiCall({ action: 'updateConfig', userId, configId, ...configData }, gasUrl);
export const deleteConfigApi       = (userId, configId, gasUrl = '')               => apiCall({ action: 'deleteConfig', userId, configId }, gasUrl);
export const toggleConfigStatusApi = (userId, configId, isActive, gasUrl = '')     => apiCall({ action: 'toggleConfigStatus', userId, configId, isActive }, gasUrl);

// ── 개별 프로그램 검증 / 신청자 / 동기화 / 웹훅 / 버전 ──
export const verifySheetApi       = (sheetUrl, gasUrl = '')                                   => apiCall({ action: 'verifySheet', sheetUrl }, gasUrl);
export const testWebhookDirectApi = (payload, gasUrl = '')                                    => apiCall({ action: 'testWebhookDirect', ...payload }, gasUrl);
export const syncAllTriggersApi   = (gasUrl = '')                                             => apiCall({ action: 'syncAllTriggers' }, gasUrl);
export const getApplicantsApi     = (userId, configId, gasUrl = '')                           => apiCall({ action: 'getApplicants', userId, configId }, gasUrl);
export const syncProgramApi       = (userId, configId, sendUnsent = true, gasUrl = '')        => apiCall({ action: 'syncProgram', userId, configId, sendUnsent }, gasUrl);
export const resendApplicantApi   = (userId, configId, rowNumber, gasUrl = '')                => apiCall({ action: 'resendApplicant', userId, configId, rowNumber }, gasUrl);
export const getLogsApi           = (userId, configId = '', gasUrl = '')                      => apiCall({ action: 'getLogs', userId, configId }, gasUrl);
export const testWebhookApi       = (userId, configId, gasUrl = '')                           => apiCall({ action: 'testWebhook', userId, configId }, gasUrl);
export const checkGasVersionApi   = (gasUrl = '')                                             => apiCall({ action: 'checkVersion' }, gasUrl);

// ── 통합 오케스트레이션: 개별 프로그램별 독립 GAS URL 자동 라우팅 ──

/**
 * 대시보드용 통합 조회:
 * 중앙 프로그램 목록 + 로컬 독립 GAS 목록을 합친 뒤,
 * 각 독립 GAS URL에서 실시간 신청자 수와 최근 로그를 병렬 조회하여 하나로 통합합니다.
 */
export const fetchAllProgramsAndLogs = async (userId) => {
  const [centralCfgRes, centralLogRes] = await Promise.all([
    getConfigApi(userId),
    getLogsApi(userId),
  ]);

  const centralConfigs = mergeLocalProgramMeta(centralCfgRes?.success ? (centralCfgRes.configs || []) : []);
  const localPrograms = getLocalPrograms(userId);

  const byId = new Map();
  centralConfigs.forEach((c) => {
    if (c?.configId) byId.set(c.configId, c);
  });
  localPrograms.forEach((lp) => {
    if (!lp?.configId) return;
    if (!byId.has(lp.configId)) {
      byId.set(lp.configId, lp);
    } else {
      const existing = byId.get(lp.configId);
      byId.set(lp.configId, { ...existing, gasUrl: existing.gasUrl || lp.gasUrl || '' });
    }
  });

  // 고유한 개별 독립 GAS URL 수집
  const extUrls = [...new Set(
    [...byId.values()]
      .map((c) => String(c.gasUrl || '').trim())
      .filter((u) => isIndependentGasUrl(u))
  )];

  let allLogs = centralLogRes?.success ? (centralLogRes.logs || []) : [];

  if (extUrls.length > 0) {
    const extResults = await Promise.all(
      extUrls.map(async (extUrl) => {
        const [cfgRes, logRes] = await Promise.all([
          getConfigApi(userId, extUrl),
          getLogsApi(userId, '', extUrl),
        ]);
        return { extUrl, cfgRes, logRes };
      })
    );

    extResults.forEach(({ extUrl, cfgRes, logRes }) => {
      if (cfgRes?.success && Array.isArray(cfgRes.configs)) {
        cfgRes.configs.forEach((remoteCfg) => {
          const prev = byId.get(remoteCfg.configId) || {};
          byId.set(remoteCfg.configId, {
            ...prev,
            ...remoteCfg,
            gasUrl: extUrl,
            execMode: 'local',
          });
        });
      }
      if (logRes?.success && Array.isArray(logRes.logs)) {
        allLogs = allLogs.concat(logRes.logs);
      }
    });
  }

  // 로그 중복 제거 및 최신순 정렬
  const seenLog = new Set();
  const dedupedLogs = allLogs
    .filter((l) => {
      const sig = `${l.timestamp}|${l.message}`;
      if (seenLog.has(sig)) return false;
      seenLog.add(sig);
      return true;
    })
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 150);

  return {
    success: true,
    configs: [...byId.values()],
    logs: dedupedLogs,
  };
};

/**
 * 개별 프로그램 저장(생성/수정):
 * - 독립 GAS URL이 입력된 경우 → 해당 프로그램 전용 GAS에 직접 저장·트리거 활성화 후 로컬/중앙 목록에 반영
 * - 독립 GAS URL이 비어 있는 경우 → 기본 중앙 GAS에 저장
 */
export const saveProgramWithGas = async (userId, payload, existingConfig = null) => {
  const newGasUrl = String(payload.gasUrl || '').trim();
  const oldGasUrl = String(existingConfig?.gasUrl || '').trim();
  const isEditing = Boolean(payload.configId);

  if (isIndependentGasUrl(newGasUrl)) {
    const extPayload = {
      ...payload,
      gasUrl: newGasUrl,
      isExternalGas: false,
      upsertIfMissing: true,
    };
    const extRes = isEditing
      ? await updateConfigApi(userId, payload.configId, extPayload, newGasUrl)
      : await addConfigApi(userId, extPayload, newGasUrl);

    if (!extRes?.success) {
      return extRes;
    }

    const finalConfigId = extRes.configId || payload.configId;
    const savedProgram = {
      ...payload,
      configId: finalConfigId,
      userId,
      gasUrl: newGasUrl,
      execMode: 'local',
    };

    saveLocalProgram(userId, savedProgram);
    saveLocalProgramMeta(finalConfigId, savedProgram);
    if (payload.sheetUrl) saveLocalProgramMeta(payload.sheetUrl, savedProgram);

    // 이전과 다른 독립 GAS URL로 바뀐 경우 기존 GAS 정리 (best effort)
    if (isEditing && oldGasUrl && oldGasUrl !== newGasUrl && isIndependentGasUrl(oldGasUrl)) {
      deleteConfigApi(userId, finalConfigId, oldGasUrl).catch(() => {});
    }

    // 중앙 목록에도 북마크 동기화 (v6.3 중앙 서버면 클라우드 목록에 자동 저장, 구버전이면 로컬 목록 유지)
    const centralBookmark = {
      ...savedProgram,
      isExternalGas: true,
      upsertIfMissing: true,
    };
    if (isEditing) {
      updateConfigApi(userId, finalConfigId, centralBookmark).catch(() => {});
    } else {
      addConfigApi(userId, centralBookmark).catch(() => {});
    }

    return {
      ...extRes,
      configId: finalConfigId,
    };
  }

  // 기본 중앙 GAS 저장
  const res = isEditing
    ? await updateConfigApi(userId, payload.configId, { ...payload, gasUrl: '', isExternalGas: false })
    : await addConfigApi(userId, { ...payload, gasUrl: '', isExternalGas: false });

  if (res?.success) {
    const finalConfigId = res.configId || payload.configId;
    saveLocalProgramMeta(finalConfigId || payload.sheetUrl, { ...payload, gasUrl: '' });
    if (payload.sheetUrl) saveLocalProgramMeta(payload.sheetUrl, { ...payload, gasUrl: '' });
    removeLocalProgram(userId, finalConfigId);

    // 이전에 독립 GAS URL을 쓰고 있었다면 해당 GAS에서도 제거 (best effort)
    if (isEditing && oldGasUrl && isIndependentGasUrl(oldGasUrl)) {
      deleteConfigApi(userId, finalConfigId, oldGasUrl).catch(() => {});
    }
  }

  return res;
};

/**
 * 개별 프로그램 삭제:
 * 독립 GAS와 중앙/로컬 목록에서 모두 안전하게 제거
 */
export const deleteProgramWithGas = async (userId, conf) => {
  const customGas = String(conf.gasUrl || '').trim();
  let primaryRes = { success: true, message: `'${conf.name}' 프로그램이 삭제되었습니다.` };

  if (isIndependentGasUrl(customGas)) {
    const extRes = await deleteConfigApi(userId, conf.configId, customGas);
    if (extRes?.success) primaryRes = extRes;
    await deleteConfigApi(userId, conf.configId).catch(() => {});
  } else {
    primaryRes = await deleteConfigApi(userId, conf.configId);
  }

  removeLocalProgram(userId, conf.configId);
  deleteLocalProgramMeta(conf.configId, conf.sheetUrl);
  return primaryRes;
};

/**
 * 개별 프로그램 활성/일시정지 토글:
 * 해당 프로그램 전용 GAS에 직접 반영
 */
export const toggleProgramStatusWithGas = async (userId, conf, nextActive) => {
  const customGas = String(conf.gasUrl || '').trim();
  const targetUrl = isIndependentGasUrl(customGas) ? customGas : '';
  const res = await toggleConfigStatusApi(userId, conf.configId, nextActive, targetUrl);
  if (res?.success && isIndependentGasUrl(customGas)) {
    saveLocalProgram(userId, { ...conf, isActive: nextActive });
    toggleConfigStatusApi(userId, conf.configId, nextActive).catch(() => {});
  }
  return res;
};
