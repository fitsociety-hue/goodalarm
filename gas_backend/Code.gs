// =============================================================
//  Good Alarm - Backend v6.1 (Google Apps Script)
//
//  ★★★ v6.1 주요 개선 사항 ★★★
//  [독립 프로그램 알람] 개별 구글 폼 응답 스프레드시트 URL 및 탭(GID)별
//                      100% 독립 트리거·독립 발송·오류 격리 보장
//  [연동 편의성 고도화] verifySheet 전체 탭(GID) 목록 & 서비스 계정 이메일 반환,
//                      저장 전 testWebhookDirect, 초기 기존응답 포함 옵션(initialMode),
//                      원격 트리거 일괄 동기화(syncAllTriggers) 지원
//  [프로그램 개별 관리] 분류(교육/프로그램/행사/기타), 정원, 담당자,
//                      설명, 설문 URL, 활성/일시정지, 커스텀 알림문 지원
//  [신뢰성 근본 강화]  LockService 동시성 제어(중복 발송 방지),
//                      주말 누적 응답 누락 버그 수정, 웹훅 실패 시 행 유실 방지,
//                      동일 시트 다중 탭 엄격 분리(무-GID 시 첫 탭 전용 매칭)
//
//  [GAS 배포 절차 (최초 1회 또는 백엔드 업그레이드 시)]
//  1. 이 코드 전체를 GAS 편집기에 붙여넣기 → Ctrl+S 저장
//  2. 배포 → 배포 관리 → ✏️ → 새 버전 선택
//  3. ★ 필수 설정 ★
//     - 다음 사용자 인증 정보로 실행: "나" (웹 앱을 액세스하는 사용자 X)
//     - 액세스 권한이 있는 사용자: "모든 사용자" (Google 계정이 있는 모든 사용자 X)
//  4. 배포 후 웹 앱 URL(/exec) 복사 → 대시보드 [시스템 연결]에 저장 → [전체 트리거 동기화] 클릭
// =============================================================

const GAS_VERSION = 63; // v6.3
const TZ = 'Asia/Seoul';
const SYSTEM_SHEET_NAMES = ['Users', 'ConfigsV2', 'Logs'];

const CONFIG_HEADERS = [
  'configId', 'userId', 'name', 'sheetUrl', 'chatWebhook',
  'lastCheckedRow', 'startDate', 'endDate', 'weekdaysOnly', 'formTriggerId',
  'category', 'description', 'capacity', 'manager', 'formUrl',
  'isActive', 'customMessage', 'createdAt', 'gasUrl', 'execMode'
];

const LOG_HEADERS = ['timestamp', 'userId', 'message', 'configId'];

// =============================================================
//  백엔드 스프레드시트 안전 접근
//  onFormSubmitHandler는 타겟 시트 컨텍스트로 실행되므로
//  Script Properties에 저장된 ID로 직접 openById() 접근
// =============================================================
function getBackendSs() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('BACKEND_SS_ID');
  if (id) {
    try { return SpreadsheetApp.openById(id); }
    catch (ex) { Logger.log('[getBackendSs] openById 실패: ' + ex.message); }
  }
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss) {
      props.setProperty('BACKEND_SS_ID', ss.getId());
      Logger.log('[getBackendSs] BACKEND_SS_ID 자동저장: ' + ss.getId());
      return ss;
    }
  } catch (ex) { Logger.log('[getBackendSs] fallback 실패: ' + ex.message); }
  return null;
}

function getSheet(name) {
  const ss = getBackendSs();
  if (!ss) { Logger.log(`[getSheet] 백엔드 SS 없음! name=${name}`); return null; }
  return ss.getSheetByName(name);
}

// =============================================================
//  DB 초기화 및 스키마 자동 마이그레이션 (기존 v5 데이터 100% 보존)
// =============================================================
function setup() {
  const ss = getBackendSs() || SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return;

  const props = PropertiesService.getScriptProperties();
  props.setProperty('BACKEND_SS_ID', ss.getId());

  const schemas = {
    'Users': ['userId', 'name', 'team', 'password'],
    'ConfigsV2': CONFIG_HEADERS,
    'Logs': LOG_HEADERS
  };

  Object.entries(schemas).forEach(([sheetName, headers]) => {
    let sh = ss.getSheetByName(sheetName);
    if (!sh) {
      sh = ss.insertSheet(sheetName);
      sh.appendRow(headers);
      return;
    }
    // 기존 시트에 누락된 확장 컬럼 헤더만 안전하게 추가
    const existingCols = sh.getLastColumn();
    if (existingCols < headers.length) {
      for (let col = existingCols + 1; col <= headers.length; col++) {
        sh.getRange(1, col).setValue(headers[col - 1]);
      }
      Logger.log(`[setup] ${sheetName} 스키마 확장 완료 (${existingCols} → ${headers.length}열)`);
    }
  });

  props.setProperty('SCHEMA_VERSION', String(GAS_VERSION));
}

function ensureSetup() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('SCHEMA_VERSION') !== String(GAS_VERSION) || !getSheet('ConfigsV2')) {
    setup();
  }
}

// =============================================================
//  폴링 트리거 확인 (doPost마다, 5분 캐시)
// =============================================================
function ensurePollingTrigger() {
  try {
    const props = PropertiesService.getScriptProperties();
    const last = parseInt(props.getProperty('pollingChecked') || '0', 10);
    if (Date.now() - last < 5 * 60 * 1000) return;
    const exists = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'checkAndSendAlarms');
    if (!exists) {
      ScriptApp.newTrigger('checkAndSendAlarms').timeBased().everyMinutes(1).create();
      Logger.log('✅ [ensurePollingTrigger] 폴링 트리거 재설치');
    }
    props.setProperty('pollingChecked', String(Date.now()));
  } catch (ex) { Logger.log('[ensurePollingTrigger] 오류: ' + ex.message); }
}

// =============================================================
//  onFormSubmit 트리거 설치 및 안전한 제거
// =============================================================
function installFormTrigger(sheetUrl) {
  try {
    const targetSs = openSpreadsheetSafely(sheetUrl);
    const ssId = targetSs.getId();
    const existing = ScriptApp.getProjectTriggers().find(t =>
      t.getHandlerFunction() === 'onFormSubmitHandler' && t.getTriggerSourceId() === ssId
    );
    if (existing) {
      Logger.log(`[installFormTrigger] 기존 재사용: ${existing.getUniqueId()}`);
      return existing.getUniqueId();
    }
    const trigger = ScriptApp.newTrigger('onFormSubmitHandler').forSpreadsheet(targetSs).onFormSubmit().create();
    Logger.log(`[installFormTrigger] ✅ 신규: ${trigger.getUniqueId()} (ssId=${ssId})`);
    return trigger.getUniqueId();
  } catch (ex) { Logger.log(`[installFormTrigger] 실패: ${ex.message}`); return ''; }
}

function removeFormTrigger(triggerId) {
  if (!triggerId) return;
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getUniqueId() === triggerId) ScriptApp.deleteTrigger(t);
  });
}

function removeFormTriggerIfUnused(triggerId, excludeConfigId) {
  if (!triggerId) return;
  const sheet = getSheet('ConfigsV2');
  if (sheet && sheet.getLastRow() > 1) {
    const data = sheet.getDataRange().getValues();
    const stillUsed = data.slice(1).some(row =>
      String(row[0]).trim() !== String(excludeConfigId).trim() &&
      String(row[9] || '').trim() === String(triggerId).trim()
    );
    if (stillUsed) {
      Logger.log(`[removeFormTriggerIfUnused] 다른 프로그램에서 사용 중이므로 트리거 유지: ${triggerId}`);
      return;
    }
  }
  removeFormTrigger(triggerId);
}

// =============================================================
//  doPost: API 라우터
// =============================================================
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ success: false, message: 'No payload' });
    }
    const data = JSON.parse(e.postData.contents);
    ensureSetup();
    ensurePollingTrigger();

    const routes = {
      register:           () => handleRegister(data),
      login:              () => handleLogin(data),
      getConfig:          () => handleGetConfig(data),
      addConfig:          () => handleAddConfig(data),
      updateConfig:       () => handleUpdateConfig(data),
      deleteConfig:       () => handleDeleteConfig(data),
      toggleConfigStatus: () => handleToggleConfigStatus(data),
      verifySheet:        () => handleVerifySheet(data),
      testWebhookDirect:  () => handleTestWebhookDirect(data),
      syncAllTriggers:    () => handleSyncAllTriggers(),
      getApplicants:      () => handleGetApplicants(data),
      syncProgram:        () => handleSyncProgram(data),
      resendApplicant:    () => handleResendApplicant(data),
      getLogs:            () => handleGetLogs(data),
      testWebhook:        () => handleTestWebhook(data),
      checkVersion:       () => ({
        success: true,
        version: GAS_VERSION,
        serviceEmail: getServiceEmail(),
        message: `Good Alarm Backend V${GAS_VERSION}`
      }),
    };

    const action = data.action;
    if (!routes[action]) return jsonResponse({ success: false, message: `알 수 없는 액션: ${action}` });
    return jsonResponse(routes[action]());
  } catch (err) {
    Logger.log('[doPost] 예외: ' + (err.stack || err.toString()));
    return jsonResponse({ success: false, message: `서버 오류: ${err.message || err.toString()}` });
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// =============================================================
//  회원가입 / 로그인
// =============================================================
function handleRegister({ name, team, password }) {
  const cleanName = String(name || '').trim();
  const cleanTeam = String(team || '').trim();
  const cleanPw   = String(password || '').trim();
  if (!cleanName || !cleanTeam || cleanPw.length !== 4) {
    return { success: false, message: '이름, 팀명, 숫자 4자리 비밀번호를 정확히 입력해주세요.' };
  }
  const sheet = getSheet('Users');
  const data = sheet.getDataRange().getValues();
  const userId = `${cleanName}_${cleanTeam}`;
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() === userId) {
      return { success: false, message: '이미 존재하는 사용자입니다.' };
    }
  }
  sheet.appendRow([userId, cleanName, cleanTeam, cleanPw]);
  return { success: true, userId, name: cleanName, team: cleanTeam };
}

function handleLogin({ name, team, password }) {
  const cleanName = String(name || '').trim();
  const cleanTeam = String(team || '').trim();
  const cleanPw   = String(password || '').trim();
  const sheet = getSheet('Users');
  const data = sheet.getDataRange().getValues();
  const userId = `${cleanName}_${cleanTeam}`;
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() === userId && String(data[i][3]).trim() === cleanPw) {
      return { success: true, userId, name: cleanName, team: cleanTeam };
    }
  }
  return { success: false, message: '이름, 팀명, 비밀번호를 확인해주세요.' };
}

// =============================================================
//  Config 행 파싱 / 직렬화 유틸
// =============================================================
function parseConfigRow(row) {
  const rawActive = row[15];
  const isActive = (rawActive === '' || rawActive === undefined || rawActive === null)
    ? true
    : (rawActive === true || String(rawActive).toLowerCase() === 'true');

  return {
    configId:       String(row[0] || '').trim(),
    userId:         String(row[1] || '').trim(),
    name:           String(row[2] || '').trim(),
    sheetUrl:       String(row[3] || '').trim(),
    chatWebhook:    String(row[4] || '').trim(),
    lastCheckedRow: parseInt(row[5], 10) || 0,
    startDate:      fmtDate(row[6], TZ),
    endDate:        fmtDate(row[7], TZ),
    weekdaysOnly:   row[8] === true || String(row[8]).toLowerCase() === 'true',
    formTriggerId:  String(row[9] || '').trim(),
    category:       String(row[10] || '').trim() || '프로그램',
    description:    String(row[11] || ''),
    capacity:       Math.max(0, parseInt(row[12], 10) || 0),
    manager:        String(row[13] || '').trim(),
    formUrl:        String(row[14] || '').trim(),
    isActive:       isActive,
    customMessage:  String(row[16] || ''),
    createdAt:      row[17] ? (row[17] instanceof Date ? row[17].toISOString() : String(row[17])) : '',
    gasUrl:         String(row[18] || '').trim(),
    execMode:       String(row[19] || '').trim() || 'local'
  };
}

function validateConfigInput({ name, sheetUrl, chatWebhook, startDate, endDate }) {
  if (!String(name || '').trim()) return '프로그램/교육 이름을 입력해주세요.';
  const cleanSheetUrl = String(sheetUrl || '').trim();
  if (!cleanSheetUrl) return '구글 스프레드시트 URL을 입력해주세요.';
  if (cleanSheetUrl.includes('script.google.com')) {
    return 'GAS 웹 앱 URL이 아닌 구글 스프레드시트 URL(docs.google.com/spreadsheets/d/...)을 입력해주세요.';
  }
  if (cleanSheetUrl.includes('docs.google.com/forms') || cleanSheetUrl.includes('forms.gle')) {
    return '구글 설문지 링크가 아닌 응답이 저장되는 구글 스프레드시트 URL을 입력해주세요.';
  }
  if (!cleanSheetUrl.includes('docs.google.com/spreadsheets')) {
    return '올바른 구글 스프레드시트 URL을 입력해주세요.';
  }
  if (!String(chatWebhook || '').trim() || !String(chatWebhook).startsWith('https://')) {
    return '올바른 구글 챗 웹훅 URL을 입력해주세요.';
  }
  if (startDate && endDate && String(startDate) > String(endDate)) {
    return '종료일은 시작일보다 빠를 수 없습니다.';
  }
  return '';
}

// =============================================================
//  프로그램 목록 조회 (실시간 신청자 수 포함)
// =============================================================
function handleGetConfig({ userId }) {
  const sheet = getSheet('ConfigsV2');
  if (!sheet || sheet.getLastRow() < 2) return { success: true, configs: [] };

  const data = sheet.getDataRange().getValues();
  const configs = [];
  const ssCache = {};

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][1]).trim() !== String(userId).trim()) continue;
    const cfg = parseConfigRow(data[i]);

    // 개별 독립 GAS(execMode === 'external')로 운영되는 프로그램은 중앙 서버에서 시트를 열지 않음
    if (cfg.execMode === 'external') {
      configs.push({
        ...cfg,
        applicantCount: null,
        pendingCount: 0,
        sheetName: '',
        sheetError: ''
      });
      continue;
    }

    // 실시간 신청자 수 및 시트 상태 확인 (같은 스프레드시트는 캐시 재사용)
    let applicantCount = Math.max(0, cfg.lastCheckedRow - 1);
    let pendingCount = 0;
    let sheetName = '';
    let sheetError = '';

    if (cfg.sheetUrl) {
      try {
        const ds = getTargetSheetCached(cfg.sheetUrl, ssCache);
        sheetName = ds.getName();
        const totalRows = ds.getLastRow();
        if (totalRows <= 1) {
          applicantCount = 0;
        } else {
          const colAtoLast = ds.getDataRange().getValues();
          applicantCount = countNonEmptyDataRows(colAtoLast);
        }
        pendingCount = totalRows > cfg.lastCheckedRow ? (totalRows - Math.max(cfg.lastCheckedRow, 1)) : 0;
      } catch (ex) {
        sheetError = ex.message || '스프레드시트 접근 불가';
      }
    }

    configs.push({
      ...cfg,
      applicantCount,
      pendingCount,
      sheetName,
      sheetError
    });
  }

  return { success: true, configs };
}

// =============================================================
//  프로그램 생성 (추가)
// =============================================================
function handleAddConfig(payload) {
  const {
    userId, configId: incomingConfigId, name, sheetUrl, chatWebhook, startDate, endDate, weekdaysOnly,
    category, description, capacity, manager, formUrl, isActive, customMessage, initialMode,
    gasUrl, isExternalGas
  } = payload;

  const validationErr = validateConfigInput(payload);
  if (validationErr) return { success: false, message: validationErr };

  const sheet = getSheet('ConfigsV2');
  if (!sheet) {
    return { success: false, message: '백엔드 시트(ConfigsV2)에 접근할 수 없습니다. GAS 편집기에서 reinstallAllTriggers를 실행해주세요.' };
  }

  // 동일한 configId가 이미 존재하면 수정으로 안전하게 upsert
  const desiredId = String(incomingConfigId || '').trim();
  if (desiredId && findConfigRow(userId, desiredId)) {
    return handleUpdateConfig({ ...payload, configId: desiredId });
  }

  const cleanSheetUrl = String(sheetUrl).trim();
  const cleanName = String(name).trim();
  const cleanCategory = String(category || '프로그램').trim() || '프로그램';
  const cleanCapacity = Math.max(0, parseInt(capacity, 10) || 0);
  const activeVal = isActive === undefined ? true : Boolean(isActive);
  const includeExisting = initialMode === 'include_existing';
  const cleanGasUrl = String(gasUrl || '').trim();
  const execMode = isExternalGas ? 'external' : 'local';

  let ds = null;
  let lastCheckedRow = 0;
  let formTriggerId = '';

  if (execMode === 'local') {
    try {
      ds = getTargetSheet(cleanSheetUrl);
      lastCheckedRow = includeExisting ? 1 : ds.getLastRow();
      formTriggerId = installFormTrigger(cleanSheetUrl);
    } catch (e) {
      const email = getServiceEmail();
      const shareHint = email ? ` (스프레드시트 [공유]에서 ${email} 계정에 편집자 권한을 추가해주세요)` : ' (스프레드시트 공유 권한을 확인해주세요)';
      return { success: false, message: `스프레드시트 접근 불가: ${e.message}${shareHint}` };
    }
  }

  const configId = desiredId || Utilities.getUuid();
  const nowIso = new Date().toISOString();

  sheet.appendRow([
    configId,
    String(userId).trim(),
    cleanName,
    cleanSheetUrl,
    String(chatWebhook).trim(),
    lastCheckedRow,
    startDate || '',
    endDate || '',
    Boolean(weekdaysOnly),
    formTriggerId,
    cleanCategory,
    String(description || '').trim(),
    cleanCapacity,
    String(manager || '').trim(),
    String(formUrl || '').trim(),
    activeVal,
    String(customMessage || '').trim(),
    nowIso,
    cleanGasUrl,
    execMode
  ]);

  if (execMode === 'external') {
    return {
      success: true,
      configId,
      message: `'${cleanName}' 개별 GAS 프로그램 목록 등록 완료`
    };
  }

  PropertiesService.getScriptProperties().setProperty('pollingChecked', '0');

  let sentExisting = 0;
  if (includeExisting && activeVal && ds && ds.getLastRow() > 1) {
    const lock = LockService.getScriptLock();
    if (lock.tryLock(15000)) {
      try {
        const newRowNum = sheet.getLastRow();
        const cfgObj = parseConfigRow(sheet.getRange(newRowNum, 1, 1, CONFIG_HEADERS.length).getValues()[0]);
        const result = processPendingRows(sheet, newRowNum, cfgObj, ds, '⚡초기 일괄발송');
        sentExisting = result.sentCount;
      } finally {
        lock.releaseLock();
      }
    }
  }

  appendLog(
    userId,
    `[${cleanName}] 새 ${cleanCategory} 생성 완료 (탭: ${ds ? ds.getName() : '-'}, 기준행: ${lastCheckedRow}${sentExisting > 0 ? `, 기존 신청자 ${sentExisting}건 즉시 발송` : ''})`,
    configId
  );

  const extraMsg = sentExisting > 0
    ? ` 기존 신청자 ${sentExisting}건의 알림도 즉시 발송되었습니다.`
    : activeVal
      ? ' ⚡ 독립 즉시 알람이 활성화되었습니다.'
      : ' (일시정지 상태로 저장됨)';

  return {
    success: true,
    configId,
    sentExisting,
    message: `'${cleanName}'이(가) 생성되었습니다.${extraMsg}`
  };
}

// =============================================================
//  프로그램 수정
// =============================================================
function handleUpdateConfig(payload) {
  const {
    userId, configId, name, sheetUrl, chatWebhook, startDate, endDate, weekdaysOnly,
    category, description, capacity, manager, formUrl, isActive, customMessage,
    gasUrl, isExternalGas, upsertIfMissing
  } = payload;

  const validationErr = validateConfigInput(payload);
  if (validationErr) return { success: false, message: validationErr };

  const sheet = getSheet('ConfigsV2');
  if (!sheet) {
    return { success: false, message: '백엔드 시트(ConfigsV2)에 접근할 수 없습니다. GAS 편집기에서 reinstallAllTriggers를 실행해주세요.' };
  }
  const data = sheet.getDataRange().getValues();
  const cleanGasUrl = String(gasUrl || '').trim();
  const execMode = isExternalGas ? 'external' : 'local';

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() !== String(configId).trim() || String(data[i][1]).trim() !== String(userId).trim()) {
      continue;
    }
    const oldUrl = String(data[i][3] || '').trim();
    const newUrl = String(sheetUrl).trim();
    const oldExecMode = String(data[i][19] || '').trim() || 'local';
    let lastCheckedRow = parseInt(data[i][5], 10) || 0;
    let formTriggerId = String(data[i][9] || '').trim();

    if (execMode === 'external') {
      if (formTriggerId) {
        removeFormTriggerIfUnused(formTriggerId, configId);
        formTriggerId = '';
      }
    } else if ((oldUrl !== newUrl || oldExecMode === 'external' || !formTriggerId) && newUrl) {
      if (formTriggerId && oldUrl !== newUrl) removeFormTriggerIfUnused(formTriggerId, configId);
      try {
        if (oldUrl !== newUrl || lastCheckedRow === 0) {
          lastCheckedRow = getTargetSheet(newUrl).getLastRow();
        }
        formTriggerId = installFormTrigger(newUrl);
      } catch (e) {
        return { success: false, message: `새 스프레드시트 접근 불가: ${e.message}` };
      }
    }

    const rowNum = i + 1;
    const existingCreatedAt = data[i][17] || new Date().toISOString();
    const cleanCategory = String(category || data[i][10] || '프로그램').trim();
    const cleanCapacity = Math.max(0, parseInt(capacity, 10) || 0);
    const activeVal = isActive === undefined ? true : Boolean(isActive);

    sheet.getRange(rowNum, 3, 1, 18).setValues([[
      String(name).trim(),
      newUrl,
      String(chatWebhook).trim(),
      lastCheckedRow,
      startDate || '',
      endDate || '',
      Boolean(weekdaysOnly),
      formTriggerId,
      cleanCategory,
      String(description || '').trim(),
      cleanCapacity,
      String(manager || '').trim(),
      String(formUrl || '').trim(),
      activeVal,
      String(customMessage || '').trim(),
      existingCreatedAt,
      cleanGasUrl,
      execMode
    ]]);

    if (execMode === 'local') {
      PropertiesService.getScriptProperties().setProperty('pollingChecked', '0');
      appendLog(userId, `[${String(name).trim()}] 프로그램 설정이 수정되었습니다.`, configId);
    }
    return { success: true, configId, message: '프로그램 설정이 저장되었습니다.' };
  }

  if (upsertIfMissing) {
    return handleAddConfig(payload);
  }
  return { success: false, message: '프로그램을 찾을 수 없습니다.' };
}

// =============================================================
//  프로그램 활성/일시정지 빠른 토글
// =============================================================
function handleToggleConfigStatus({ userId, configId, isActive }) {
  const sheet = getSheet('ConfigsV2');
  if (!sheet) {
    return { success: false, message: '백엔드 시트(ConfigsV2)에 접근할 수 없습니다. GAS 편집기에서 reinstallAllTriggers를 실행해주세요.' };
  }
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() !== String(configId).trim() || String(data[i][1]).trim() !== String(userId).trim()) {
      continue;
    }
    const nextActive = Boolean(isActive);
    const configName = String(data[i][2] || '').trim();
    sheet.getRange(i + 1, 16).setValue(nextActive);
    appendLog(
      userId,
      nextActive ? `[${configName}] ▶️ 알람 운영을 재개했습니다.` : `[${configName}] ⏸️ 알람을 일시정지했습니다.`,
      configId
    );
    return {
      success: true,
      isActive: nextActive,
      message: nextActive ? `'${configName}' 알람이 활성화되었습니다.` : `'${configName}' 알람이 일시정지되었습니다.`
    };
  }
  return { success: false, message: '프로그램을 찾을 수 없습니다.' };
}

// =============================================================
//  프로그램 삭제 (공용 트리거 안전 처리)
// =============================================================
function handleDeleteConfig({ userId, configId }) {
  const sheet = getSheet('ConfigsV2');
  if (!sheet) {
    return { success: false, message: '백엔드 시트(ConfigsV2)에 접근할 수 없습니다. GAS 편집기에서 reinstallAllTriggers를 실행해주세요.' };
  }
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() !== String(configId).trim() || String(data[i][1]).trim() !== String(userId).trim()) {
      continue;
    }
    const triggerId = String(data[i][9] || '').trim();
    const configName = String(data[i][2] || '').trim();
    removeFormTriggerIfUnused(triggerId, configId);
    sheet.deleteRow(i + 1);
    appendLog(userId, `[${configName}] 프로그램이 삭제되었습니다.`, configId);
    return { success: true, message: `'${configName}' 프로그램이 삭제되었습니다.` };
  }
  return { success: false, message: '설정을 찾을 수 없거나 권한이 없습니다.' };
}

// =============================================================
//  스프레드시트 연결 미리보기/검증 + 전체 탭(GID) 목록 반환
// =============================================================
function handleVerifySheet({ sheetUrl }) {
  const cleanUrl = String(sheetUrl || '').trim();
  if (!cleanUrl || !cleanUrl.includes('docs.google.com/spreadsheets')) {
    return { success: false, message: '올바른 구글 스프레드시트 URL(https://docs.google.com/spreadsheets/d/...)을 입력해주세요.' };
  }
  const serviceEmail = getServiceEmail();
  try {
    const ss = openSpreadsheetSafely(cleanUrl);
    const ds = getTargetSheetFromSs(ss, cleanUrl);
    const totalRows = ds.getLastRow();
    const lastCol = ds.getLastColumn();
    const headers = lastCol > 0 && totalRows > 0
      ? ds.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h || '').trim())
      : [];
    const applicantCount = totalRows > 1 ? countNonEmptyDataRows(ds.getDataRange().getValues()) : 0;

    // 스프레드시트 내 응답 시트 탭 목록 반환 (내부 DB 탭 Users/ConfigsV2/Logs 제외)
    const userSheets = ss.getSheets().filter(sh => !SYSTEM_SHEET_NAMES.includes(sh.getName()));
    const targetTabs = userSheets.length > 0 ? userSheets : ss.getSheets();
    const sheets = targetTabs.map(sh => {
      const shRows = sh.getLastRow();
      return {
        gid: sh.getSheetId(),
        name: sh.getName(),
        rowCount: shRows,
        applicantCount: Math.max(0, shRows - 1)
      };
    });

    return {
      success: true,
      spreadsheetId: ss.getId(),
      spreadsheetName: ss.getName(),
      sheetName: ds.getName(),
      selectedGid: ds.getSheetId(),
      headers,
      totalRows,
      applicantCount,
      sheets,
      serviceEmail,
      message: `연결 성공! [${ss.getName()} / ${ds.getName()}] (현재 신청자 ${applicantCount}명)`
    };
  } catch (ex) {
    const shareHint = serviceEmail
      ? ` 해당 스프레드시트 [공유]에서 '${serviceEmail}' 계정에 편집자 권한을 추가한 뒤 다시 시도해주세요.`
      : ' 스프레드시트 공유 권한을 확인해주세요.';
    return {
      success: false,
      serviceEmail,
      message: `스프레드시트 접근 실패: ${ex.message}.${shareHint}`
    };
  }
}

// =============================================================
//  저장 전 구글 챗 웹훅 즉시 테스트
// =============================================================
function handleTestWebhookDirect({ chatWebhook, name, category, manager }) {
  const url = String(chatWebhook || '').trim();
  if (!url || !url.startsWith('https://')) {
    return { success: false, message: '올바른 구글 챗 웹훅 URL(https://...)을 입력해주세요.' };
  }
  const now = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
  const testText = [
    '✅ *[Good Alarm 사전 연결 테스트]*',
    `• 분류: ${String(category || '프로그램').trim()}`,
    `• 프로그램명: *${String(name || '새 프로그램').trim()}*`,
    manager ? `• 담당자: ${String(manager).trim()}` : '',
    `• 확인 시각: ${now}`,
    '',
    '이 메시지가 보이면 구글 챗 웹훅이 정상 연결된 것입니다!'
  ].filter(Boolean).join('\n');

  const ok = sendWebhook(url, testText);
  return {
    success: ok,
    message: ok
      ? '구글 챗으로 사전 테스트 메시지를 발송했습니다! 채팅방을 확인해주세요.'
      : '웹훅 전송에 실패했습니다. 구글 챗 스페이스 웹훅 URL이 올바른지 확인해주세요.'
  };
}

// =============================================================
//  원격 전체 트리거 동기화 (대시보드 GAS 설정 모달에서 실행)
// =============================================================
function handleSyncAllTriggers() {
  try {
    reinstallAllTriggers();
    const triggers = ScriptApp.getProjectTriggers();
    const formCount = triggers.filter(t => t.getHandlerFunction() === 'onFormSubmitHandler').length;
    const pollCount = triggers.filter(t => t.getHandlerFunction() === 'checkAndSendAlarms').length;
    return {
      success: true,
      formTriggerCount: formCount,
      pollingTriggerCount: pollCount,
      serviceEmail: getServiceEmail(),
      message: `트리거 동기화 완료! (실시간 폼 트리거 ${formCount}개, 1분 폴링 ${pollCount}개 활성)`
    };
  } catch (ex) {
    return { success: false, message: `트리거 동기화 실패: ${ex.message}` };
  }
}

// =============================================================
//  개별 프로그램 신청자 목록 조회
// =============================================================
function handleGetApplicants({ userId, configId }) {
  const found = findConfigRow(userId, configId);
  if (!found) return { success: false, message: '프로그램을 찾을 수 없습니다.' };

  const { cfg } = found;
  if (!cfg.sheetUrl) return { success: false, message: '연결된 스프레드시트 URL이 없습니다.' };

  try {
    const ds = getTargetSheet(cfg.sheetUrl);
    const totalRows = ds.getLastRow();
    if (totalRows === 0) {
      return {
        success: true,
        sheetName: ds.getName(),
        headers: [],
        applicants: [],
        totalApplicants: 0,
        lastCheckedRow: cfg.lastCheckedRow,
        pendingCount: 0
      };
    }

    const values = ds.getDataRange().getValues();
    const headers = (values[0] || []).map(h => String(h || '').trim());
    const applicants = [];

    for (let r = 1; r < values.length; r++) {
      const row = values[r];
      if (!row || row.every(c => String(c == null ? '' : c).trim() === '')) continue;
      const rowNumber = r + 1;
      applicants.push({
        rowNumber,
        notified: rowNumber <= cfg.lastCheckedRow,
        values: row.map(cell => formatCellValue(cell, TZ))
      });
    }

    const pendingCount = applicants.filter(a => !a.notified).length;

    return {
      success: true,
      sheetName: ds.getName(),
      headers,
      applicants,
      totalApplicants: applicants.length,
      lastCheckedRow: cfg.lastCheckedRow,
      pendingCount
    };
  } catch (ex) {
    return { success: false, message: `신청자 목록 조회 실패: ${ex.message}` };
  }
}

// =============================================================
//  개별 프로그램 수동 동기화 & 미발송 알림 즉시 체크/발송
// =============================================================
function handleSyncProgram({ userId, configId, sendUnsent }) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: '다른 알림 작업이 진행 중입니다. 잠시 후 다시 시도해주세요.' };
  }

  try {
    const found = findConfigRow(userId, configId);
    if (!found) return { success: false, message: '프로그램을 찾을 수 없습니다.' };

    const { sheet, rowNum, cfg } = found;
    if (!cfg.sheetUrl) return { success: false, message: '연결된 스프레드시트 URL이 없습니다.' };

    const ds = getTargetSheet(cfg.sheetUrl);
    if (!sendUnsent) {
      const totalRows = ds.getLastRow();
      const applicantCount = totalRows > 1 ? countNonEmptyDataRows(ds.getDataRange().getValues()) : 0;
      const pendingCount = totalRows > cfg.lastCheckedRow ? (totalRows - Math.max(cfg.lastCheckedRow, 1)) : 0;
      return {
        success: true,
        applicantCount,
        pendingCount,
        lastCheckedRow: cfg.lastCheckedRow,
        message: `동기화 완료 (신청자 ${applicantCount}명, 미발송 ${pendingCount}건)`
      };
    }

    if (!cfg.chatWebhook) {
      return { success: false, message: '구글 챗 웹훅 URL이 등록되지 않았습니다.' };
    }

    const result = processPendingRows(sheet, rowNum, cfg, ds, '🔄수동 동기화');
    const summaryMsg = result.sentCount > 0
      ? `신규 신청자 ${result.sentCount}건의 알림을 발송했습니다.` + (result.failedCount > 0 ? ` (실패 ${result.failedCount}건)` : '')
      : result.failedCount > 0
        ? `알림 발송에 실패했습니다 (${result.failedCount}건). 웹훅 URL을 확인해주세요.`
        : '새로 발송할 미처리 신청자가 없습니다.';

    return {
      success: result.failedCount === 0,
      sentCount: result.sentCount,
      failedCount: result.failedCount,
      lastCheckedRow: result.lastCheckedRow,
      message: summaryMsg
    };
  } catch (ex) {
    return { success: false, message: `동기화 중 오류: ${ex.message}` };
  } finally {
    lock.releaseLock();
  }
}

// =============================================================
//  특정 신청자 알림 수동 재발송
// =============================================================
function handleResendApplicant({ userId, configId, rowNumber }) {
  const found = findConfigRow(userId, configId);
  if (!found) return { success: false, message: '프로그램을 찾을 수 없습니다.' };

  const { cfg } = found;
  if (!cfg.chatWebhook) return { success: false, message: '구글 챗 웹훅 URL이 등록되지 않았습니다.' };

  const targetRow = parseInt(rowNumber, 10);
  if (!targetRow || targetRow < 2) return { success: false, message: '올바른 신청자 행 번호가 아닙니다.' };

  try {
    const ds = getTargetSheet(cfg.sheetUrl);
    const totalRows = ds.getLastRow();
    if (targetRow > totalRows) return { success: false, message: '해당 신청자 행을 찾을 수 없습니다.' };

    const allValues = ds.getDataRange().getValues();
    const headers = allValues[0] || [];
    const rowData = allValues[targetRow - 1];
    if (!rowData || rowData.every(c => String(c == null ? '' : c).trim() === '')) {
      return { success: false, message: '비어있는 행입니다.' };
    }

    const totalApplicants = countNonEmptyDataRows(allValues);
    const msg = buildMessage(cfg, headers, rowData, totalApplicants, true);
    const ok = sendWebhook(cfg.chatWebhook, msg);

    appendLog(
      userId,
      ok ? `[${cfg.name}] 🔁수동 재발송 성공 (row ${targetRow})\n${msg}` : `[${cfg.name}] ❌수동 재발송 실패 (row ${targetRow})`,
      cfg.configId
    );

    // 아직 lastCheckedRow보다 뒤쪽 행이었는데 재발송에 성공했고 바로 다음 행이면 포인터 갱신은 수동 동기화에 위임
    return {
      success: ok,
      message: ok ? `${targetRow - 1}번 신청자 알림을 구글 챗으로 재발송했습니다.` : '웹훅 전송에 실패했습니다. URL을 확인해주세요.'
    };
  } catch (ex) {
    return { success: false, message: `재발송 오류: ${ex.message}` };
  }
}

// =============================================================
//  로그 조회 (전체 또는 특정 configId 필터 지원)
// =============================================================
function handleGetLogs({ userId, configId }) {
  const sheet = getSheet('Logs');
  if (!sheet || sheet.getLastRow() < 2) return { success: true, logs: [] };

  let targetName = '';
  if (configId) {
    const found = findConfigRow(userId, configId);
    if (found) targetName = found.cfg.name;
  }

  const data = sheet.getDataRange().getValues();
  const logs = [];
  const limit = configId ? 150 : 120;

  for (let i = data.length - 1; i >= 1; i--) {
    if (String(data[i][1]).trim() !== String(userId).trim()) continue;
    const rowConfigId = String(data[i][3] || '').trim();
    const msg = String(data[i][2] || '');

    if (configId) {
      const matchedById = rowConfigId && rowConfigId === String(configId).trim();
      const matchedByLegacyName = !rowConfigId && targetName && msg.includes(`[${targetName}]`);
      if (!matchedById && !matchedByLegacyName) continue;
    }

    logs.push({
      timestamp: data[i][0],
      message: msg,
      configId: rowConfigId
    });
    if (logs.length >= limit) break;
  }

  return { success: true, logs };
}

// =============================================================
//  웹훅 테스트
// =============================================================
function handleTestWebhook({ userId, configId }) {
  const found = findConfigRow(userId, configId);
  if (!found) return { success: false, message: '프로그램을 찾을 수 없습니다.' };

  const { cfg } = found;
  if (!cfg.chatWebhook) return { success: false, message: '웹훅 URL이 등록되지 않았습니다.' };

  const now = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
  const testText = [
    `✅ *[Good Alarm 연결 테스트]*`,
    `• 분류: ${cfg.category}`,
    `• 프로그램명: *${cfg.name}*`,
    cfg.manager ? `• 담당자: ${cfg.manager}` : '',
    `• 상태: ${cfg.isActive ? '운영 중' : '일시정지'}`,
    `• 확인 시각: ${now}`
  ].filter(Boolean).join('\n');

  const ok = sendWebhook(cfg.chatWebhook, testText);
  appendLog(
    userId,
    ok ? `[테스트] [${cfg.name}] 웹훅 연결 성공 ✅` : `[테스트] [${cfg.name}] 웹훅 전송 실패 ❌`,
    cfg.configId
  );

  return {
    success: ok,
    message: ok ? '구글 챗으로 테스트 메시지를 발송했습니다!' : '웹훅 전송 실패. URL을 확인해주세요.'
  };
}

// =============================================================
//  ★ 공통 발송 가능 여부 검증 (즉시 알람 & 폴링 100% 동일 규칙)
// =============================================================
function shouldSendNow(cfg, todayStr, day, hour) {
  if (cfg.execMode === 'external') return { ok: false, reason: '개별 GAS에서 독립 실행' };
  if (!cfg.isActive) return { ok: false, reason: '일시정지 상태' };
  if (!cfg.sheetUrl || !cfg.chatWebhook) return { ok: false, reason: 'URL/웹훅 없음' };
  if (cfg.startDate && todayStr < cfg.startDate) return { ok: false, reason: '시작일 미도래' };
  if (cfg.endDate && todayStr > cfg.endDate) return { ok: false, reason: '종료일 초과' };
  if (cfg.weekdaysOnly && (day === 0 || day === 6)) return { ok: false, reason: '주말 제외' };
  if (cfg.weekdaysOnly && day === 1 && hour < 9) return { ok: false, reason: '월요일 오전 9시 이전 대기' };
  return { ok: true, reason: '' };
}

// =============================================================
//  ★ 공통 미발송 행 순차 발송 엔진
//  - 주말 누적 응답 누락 방지
//  - 웹훅 실패 시 행 포인터 고정 (유실 방지)
//  - 시트 초기화 자동 감지
// =============================================================
function processPendingRows(cfgSheet, rowNum, cfg, ds, sourceLabel) {
  let lastChecked = cfg.lastCheckedRow;
  const totalRows = ds.getLastRow();

  if (totalRows < lastChecked) {
    const resetVal = totalRows >= 1 ? 1 : 0;
    Logger.log(`[${sourceLabel}] [${cfg.name}] ⚠️ 시트 초기화 감지: ${lastChecked} → ${resetVal}`);
    appendLog(cfg.userId, `[${cfg.name}] ⚠️ 시트 초기화 감지 → 기준 행 자동 재설정`, cfg.configId);
    cfgSheet.getRange(rowNum, 6).setValue(resetVal);
    lastChecked = resetVal;
  }

  if (totalRows <= Math.max(lastChecked, 1)) {
    return { sentCount: 0, failedCount: 0, lastCheckedRow: lastChecked };
  }

  const targetData = ds.getDataRange().getValues();
  const headers = targetData[0] || [];
  const startIdx = Math.max(lastChecked, 1); // 0-indexed: index 1 = Sheet Row 2

  let sentCount = 0;
  let failedCount = 0;
  let runningApplicants = countNonEmptyDataRows(targetData.slice(0, startIdx));

  for (let r = startIdx; r < targetData.length; r++) {
    const rowData = targetData[r];
    const sheetRowNum = r + 1;

    if (!rowData || rowData.every(c => String(c == null ? '' : c).trim() === '')) {
      lastChecked = sheetRowNum;
      cfgSheet.getRange(rowNum, 6).setValue(lastChecked);
      continue;
    }

    runningApplicants++;
    const msg = buildMessage(cfg, headers, rowData, runningApplicants, false);
    const ok = sendWebhook(cfg.chatWebhook, msg);

    if (ok) {
      sentCount++;
      lastChecked = sheetRowNum;
      cfgSheet.getRange(rowNum, 6).setValue(lastChecked);
      appendLog(cfg.userId, `[${cfg.name}] ${sourceLabel} 성공 (row ${sheetRowNum})\n${msg}`, cfg.configId);
    } else {
      failedCount++;
      appendLog(cfg.userId, `[${cfg.name}] ❌${sourceLabel} 실패 (row ${sheetRowNum}) - 다음 주기에 재시도됩니다.`, cfg.configId);
      break; // 실패한 행 이후는 유실 방지를 위해 중단하고 다음 폴링에서 재시도
    }
  }

  return { sentCount, failedCount, lastCheckedRow: lastChecked };
}

// =============================================================
//  ★ 폼 제출 즉시 알람 핸들러
// =============================================================
function onFormSubmitHandler(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    Logger.log('[onFormSubmitHandler] Lock 대기 초과 → 1분 폴링 백업에 위임');
    return;
  }

  try {
    if (!e || !e.source || !e.range) return;
    const ss = e.source;
    const srcSheet = e.range.getSheet();
    const ssId = ss.getId();
    const srcSheetId = srcSheet.getSheetId();
    Logger.log(`[onFormSubmitHandler] ⚡ 폼 제출 감지! ssId=${ssId}, sheetId=${srcSheetId}, row=${e.range.getRow()}`);

    const cfgSheet = getSheet('ConfigsV2');
    if (!cfgSheet || cfgSheet.getLastRow() < 2) {
      Logger.log('[onFormSubmitHandler] ❌ ConfigsV2 없음 → reinstallAllTriggers 실행 필요');
      return;
    }

    const cfgData = cfgSheet.getDataRange().getValues();
    const { todayStr, day, hour } = getNowKstParts();
    const firstSheetId = getTargetSheetFromSs(ss, '').getSheetId();

    for (let i = 1; i < cfgData.length; i++) {
      const cfg = parseConfigRow(cfgData[i]);
      if (!cfg.sheetUrl) continue;

      // URL에서 스프레드시트 ID를 즉시 추출하여 불일치 시 조용히 스킵 (성능 향상 + 오탐 로그 제거)
      const cfgSsId = extractSpreadsheetId(cfg.sheetUrl);
      if (cfgSsId !== ssId) continue;

      // 동일 스프레드시트 내 탭(GID) 엄격 매칭 (URL에 GID가 없으면 첫 번째 탭과만 매칭)
      const cfgGid = extractGid(cfg.sheetUrl);
      const expectedGid = cfgGid !== null ? cfgGid : firstSheetId;
      if (expectedGid !== srcSheetId) continue;

      const gate = shouldSendNow(cfg, todayStr, day, hour);
      if (!gate.ok) {
        Logger.log(`  [${cfg.name}] 발송 보류 (${gate.reason})`);
        continue;
      }

      // 각 프로그램별 예외 완전 격리 (A 프로그램 오류가 B 프로그램 발송에 영향을 주지 않음)
      try {
        const result = processPendingRows(cfgSheet, i + 1, cfg, srcSheet, '⚡즉시 발송');
        Logger.log(`[onFormSubmitHandler] [${cfg.name}] 완료: 성공 ${result.sentCount}건, 실패 ${result.failedCount}건`);
      } catch (cfgEx) {
        Logger.log(`[onFormSubmitHandler] [${cfg.name}] 개별 처리 오류: ${cfgEx.message}`);
        appendLog(cfg.userId, `[${cfg.name}] ❌즉시 발송 오류: ${cfgEx.message}`, cfg.configId);
      }
    }
  } catch (ex) {
    Logger.log('[onFormSubmitHandler] 예외: ' + (ex.stack || ex.message));
  } finally {
    lock.releaseLock();
  }
}

// =============================================================
//  ★ 1분 폴링 백업 알람 (주말 누적분 일괄 발송 & 트리거 자가 복구)
// =============================================================
function checkAndSendAlarms() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    Logger.log('[polling] Lock 사용 중 - 다음 분으로 스킵');
    return;
  }

  try {
    const sheet = getSheet('ConfigsV2');
    if (!sheet || sheet.getLastRow() < 2) return;

    const data = sheet.getDataRange().getValues();
    const { todayStr, day, hour } = getNowKstParts();

    // 폼 트리거 자동 검증·재설치 (활성 프로그램 기준)
    try {
      const allTriggers = ScriptApp.getProjectTriggers();
      for (let i = 1; i < data.length; i++) {
        const cfg = parseConfigRow(data[i]);
        if (!cfg.sheetUrl || !cfg.isActive || cfg.execMode === 'external') continue;
        const isActiveTrigger = cfg.formTriggerId && allTriggers.some(t => t.getUniqueId() === cfg.formTriggerId);
        if (!isActiveTrigger) {
          const newId = installFormTrigger(cfg.sheetUrl);
          if (newId) {
            sheet.getRange(i + 1, 10).setValue(newId);
            Logger.log(`✅ [${cfg.name}] 폼 트리거 자동 복구: ${newId}`);
          }
        }
      }
    } catch (ex) { Logger.log('[polling] 트리거검증 오류: ' + ex.message); }

    // 미처리 신청자 발송
    const ssCache = {};
    for (let i = 1; i < data.length; i++) {
      const cfg = parseConfigRow(data[i]);
      const gate = shouldSendNow(cfg, todayStr, day, hour);
      if (!gate.ok) continue;

      try {
        const ds = getTargetSheetCached(cfg.sheetUrl, ssCache);
        const result = processPendingRows(sheet, i + 1, cfg, ds, '📋폴링 발송');
        if (result.sentCount > 0 || result.failedCount > 0) {
          Logger.log(`[polling] [${cfg.name}] 성공 ${result.sentCount}건, 실패 ${result.failedCount}건`);
        }
      } catch (ex) {
        Logger.log(`[polling] [${cfg.name}] 예외: ${ex.stack || ex.message}`);
        appendLog(cfg.userId, `[${cfg.name}] ❌폴링 오류: ${ex.message}`, cfg.configId);
      }
    }
  } finally {
    lock.releaseLock();
  }
}

// =============================================================
//  ★★★ 배포 후 반드시 실행! reinstallAllTriggers
// =============================================================
function reinstallAllTriggers() {
  setup();

  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'checkAndSendAlarms') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('checkAndSendAlarms').timeBased().everyMinutes(1).create();
  PropertiesService.getScriptProperties().setProperty('pollingChecked', '0');
  Logger.log('✅ 폴링 트리거 재설치 완료');

  const sheet = getSheet('ConfigsV2');
  if (sheet && sheet.getLastRow() > 1) {
    const data = sheet.getDataRange().getValues();
    // 기존 폼 트리거 정리 후 중복 없이 재설치
    ScriptApp.getProjectTriggers().forEach(t => {
      if (t.getHandlerFunction() === 'onFormSubmitHandler') ScriptApp.deleteTrigger(t);
    });
    for (let i = 1; i < data.length; i++) {
      const cfg = parseConfigRow(data[i]);
      if (!cfg.sheetUrl || cfg.execMode === 'external') continue;
      const newId = installFormTrigger(cfg.sheetUrl);
      sheet.getRange(i + 1, 10).setValue(newId || '');
      Logger.log(`✅ [${cfg.name}] 폼 트리거: ${newId || '실패'}`);
    }
  }

  const backendId = PropertiesService.getScriptProperties().getProperty('BACKEND_SS_ID');
  Logger.log(`✅ reinstallAllTriggers v${GAS_VERSION} 완료. BACKEND_SS_ID=${backendId}`);
}
function setupTrigger() { reinstallAllTriggers(); }

// =============================================================
//  진단 (GAS 에디터에서 실행)
// =============================================================
function diagnosisAll() {
  Logger.log(`=== Good Alarm v${GAS_VERSION} 진단 ===`);
  Logger.log(`시각: ${Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss')}`);
  Logger.log(`BACKEND_SS_ID: ${PropertiesService.getScriptProperties().getProperty('BACKEND_SS_ID') || '❌ 미설정!'}`);
  const triggers = ScriptApp.getProjectTriggers();
  Logger.log(`폴링트리거: ${triggers.filter(t => t.getHandlerFunction() === 'checkAndSendAlarms').length}개`);
  const formTrig = triggers.filter(t => t.getHandlerFunction() === 'onFormSubmitHandler');
  Logger.log(`폼트리거: ${formTrig.length}개`);
  formTrig.forEach((t, i) => Logger.log(`  [${i}] src=${t.getTriggerSourceId()}`));

  const sheet = getSheet('ConfigsV2');
  if (!sheet) { Logger.log('❌ ConfigsV2 없음'); return; }
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    const cfg = parseConfigRow(data[i]);
    Logger.log(`\n[${i}] [${cfg.category}] ${cfg.name} (${cfg.isActive ? '운영중' : '일시정지'}): webhook=${cfg.chatWebhook ? '✅' : '❌'}, lastChecked=${cfg.lastCheckedRow}, 정원=${cfg.capacity || '무제한'}`);
    if (cfg.sheetUrl) {
      try {
        const ds = getTargetSheet(cfg.sheetUrl);
        const tot = ds.getLastRow();
        Logger.log(`  시트[${ds.getName()}]: ${tot}행, 미처리: ${Math.max(0, tot - cfg.lastCheckedRow)}행`);
      } catch (ex) { Logger.log(`  시트접근오류: ${ex.message}`); }
    }
  }
  Logger.log('=== 진단완료 ===');
}

// =============================================================
//  공통 유틸
// =============================================================
function getServiceEmail() {
  try {
    return Session.getEffectiveUser().getEmail() || '';
  } catch (ex) {
    return '';
  }
}

function findConfigRow(userId, configId) {
  const sheet = getSheet('ConfigsV2');
  if (!sheet || sheet.getLastRow() < 2) return null;
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() === String(configId).trim() &&
        String(data[i][1]).trim() === String(userId).trim()) {
      return { sheet, rowNum: i + 1, cfg: parseConfigRow(data[i]) };
    }
  }
  return null;
}

function getNowKstParts() {
  const nowKstStr = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
  const todayStr = nowKstStr.substring(0, 10);
  const safeDate = new Date(nowKstStr.replace(/-/g, '/'));
  return { nowKstStr, todayStr, day: safeDate.getDay(), hour: safeDate.getHours() };
}

function extractSpreadsheetId(url) {
  const match = String(url || '').match(/\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : '';
}

function openSpreadsheetSafely(url) {
  const cleanUrl = String(url || '').trim();
  const ssId = extractSpreadsheetId(cleanUrl);
  if (ssId) {
    return SpreadsheetApp.openById(ssId);
  }
  return SpreadsheetApp.openByUrl(cleanUrl);
}

function extractGid(url) {
  const matches = [...String(url || '').matchAll(/[?&#]gid=([0-9]+)/g)];
  if (matches.length === 0) return null;
  return parseInt(matches[matches.length - 1][1], 10);
}

function getTargetSheetFromSs(ss, url) {
  const gid = extractGid(url);
  if (gid !== null) {
    const found = ss.getSheets().find(s => s.getSheetId() === gid);
    if (found) return found;
  }
  const firstUserSheet = ss.getSheets().find(s => !SYSTEM_SHEET_NAMES.includes(s.getName()));
  return firstUserSheet || ss.getSheets()[0];
}

function getTargetSheet(url) {
  const ss = openSpreadsheetSafely(url);
  return getTargetSheetFromSs(ss, url);
}

function getTargetSheetCached(url, ssCache) {
  const ssId = extractSpreadsheetId(url);
  if (ssId && ssCache[ssId]) {
    return getTargetSheetFromSs(ssCache[ssId], url);
  }
  const ss = openSpreadsheetSafely(url);
  if (ssId) ssCache[ssId] = ss;
  return getTargetSheetFromSs(ss, url);
}

function countNonEmptyDataRows(values) {
  let count = 0;
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (row && row.some(c => String(c == null ? '' : c).trim() !== '')) count++;
  }
  return count;
}

function formatCellValue(val, tz) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    const formatted = Utilities.formatDate(val, tz, 'yyyy-MM-dd HH:mm:ss');
    return formatted.endsWith(' 00:00:00') ? formatted.substring(0, 10) : formatted;
  }
  return String(val);
}

function buildMessage(cfg, headers, rowData, currentApplicantCount, isResend) {
  const prefix = isResend ? '🔁 [재발송] ' : '🔔 ';
  const catLabel = cfg.category ? `[${cfg.category}] ` : '';
  const lines = [
    `${prefix}*${catLabel}${cfg.name || '새 알림'}* 새로운 신청자가 등록되었습니다!`
  ];

  if (currentApplicantCount > 0) {
    if (cfg.capacity > 0) {
      let capStatus = '';
      if (currentApplicantCount === cfg.capacity) capStatus = ' 🎯 *정원 마감!*';
      else if (currentApplicantCount > cfg.capacity) capStatus = ' 🚨 *정원 초과!*';
      lines.push(`👥 신청 현황: *${currentApplicantCount}명 / 정원 ${cfg.capacity}명*${capStatus}`);
    } else {
      lines.push(`👥 누적 신청자: *${currentApplicantCount}명*`);
    }
  }

  if (cfg.customMessage) {
    lines.push(`📌 ${cfg.customMessage}`);
  }

  lines.push('');

  for (let c = 0; c < headers.length; c++) {
    const key = String(headers[c] || '').trim();
    if (!key) continue;
    const val = formatCellValue(rowData[c], TZ);
    lines.push(`• ${key}: ${val}`);
  }

  return lines.join('\n');
}

function sendWebhook(url, text) {
  if (!url) return false;
  try {
    const res = UrlFetchApp.fetch(url.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      payload: JSON.stringify({ text }),
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    if (code < 200 || code >= 300) {
      Logger.log(`[sendWebhook] HTTP ${code}: ${res.getContentText().substring(0, 200)}`);
    }
    return code >= 200 && code < 300;
  } catch (ex) {
    Logger.log(`[sendWebhook] 예외: ${ex.message}`);
    return false;
  }
}

function appendLog(userId, message, configId) {
  const sheet = getSheet('Logs');
  if (sheet) sheet.appendRow([new Date().toISOString(), userId, message, configId || '']);
}

function fmtDate(val, tz) {
  if (!val) return '';
  if (val instanceof Date) return Utilities.formatDate(val, tz, 'yyyy-MM-dd');
  return String(val).split('T')[0];
}

function doGet() {
  setup();
  ensurePollingTrigger();
  return ContentService
    .createTextOutput(`Good Alarm Backend V${GAS_VERSION} Active.`)
    .setMimeType(ContentService.MimeType.TEXT);
}
