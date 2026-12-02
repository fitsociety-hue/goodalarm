export const PROGRAM_CATEGORIES = [
  { id: '교육', label: '교육', bg: '#EEF2FF', color: '#4338CA', border: '#C7D2FE' },
  { id: '프로그램', label: '프로그램', bg: '#ECFDF5', color: '#047857', border: '#A7F3D0' },
  { id: '행사', label: '행사', bg: '#FFF7ED', color: '#C2410C', border: '#FED7AA' },
  { id: '기타', label: '기타', bg: '#F3F4F6', color: '#374151', border: '#D1D5DB' },
];

export const getCategoryMeta = (category) => {
  return PROGRAM_CATEGORIES.find((c) => c.id === category) || PROGRAM_CATEGORIES[1];
};

export const getTodayKst = () => {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().split('T')[0];
};

export const formatDateLabel = (dateStr) => {
  if (!dateStr) return '';
  if (typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  try {
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return String(dateStr);
    return new Date(d.getTime() + 9 * 60 * 60 * 1000).toISOString().split('T')[0];
  } catch {
    return String(dateStr);
  }
};

export const formatPeriodLabel = (startDate, endDate) => {
  const start = formatDateLabel(startDate);
  const end = formatDateLabel(endDate);
  if (start && end) return `${start} ~ ${end}`;
  if (start) return `${start} 부터`;
  if (end) return `${end} 까지`;
  return '상시 운영';
};

/**
 * 프로그램의 현재 운영 상태를 계산합니다.
 * 우선순위: 일시정지 > 기간만료 > 모집예정 > 정원마감 > 운영중
 */
export const getProgramStatus = (conf, todayStr = getTodayKst()) => {
  const isActive = conf.isActive !== false;
  const start = formatDateLabel(conf.startDate);
  const end = formatDateLabel(conf.endDate);
  const capacity = Number(conf.capacity) || 0;
  const applicants = Number(conf.applicantCount) || 0;

  if (!isActive) {
    return { key: 'paused', label: '일시정지', bg: '#FEF3C7', color: '#92400E', border: '#FDE68A' };
  }
  if (end && end < todayStr) {
    return { key: 'expired', label: '기간만료', bg: '#F3F4F6', color: '#4B5563', border: '#D1D5DB' };
  }
  if (start && start > todayStr) {
    return { key: 'scheduled', label: '모집예정', bg: '#E0F2FE', color: '#0369A1', border: '#BAE6FD' };
  }
  if (capacity > 0 && applicants >= capacity) {
    return { key: 'full', label: applicants > capacity ? '정원초과' : '정원마감', bg: '#FEE2E2', color: '#B91C1C', border: '#FECACA' };
  }
  return { key: 'active', label: '운영 중', bg: '#D1FAE5', color: '#065F46', border: '#A7F3D0' };
};

export const getCapacityPercentage = (applicantCount, capacity) => {
  const cap = Number(capacity) || 0;
  if (cap <= 0) return 0;
  return Math.min(100, Math.round(((Number(applicantCount) || 0) / cap) * 100));
};

export const setSheetUrlGid = (rawUrl, gid) => {
  const url = String(rawUrl || '').trim();
  if (!url || gid === undefined || gid === null) return url;
  const cleanBase = url.replace(/([#?&])gid=[0-9]+/g, '$1').replace(/[?&]#/, '#').replace(/[?&#]+$/, '');
  return `${cleanBase}#gid=${gid}`;
};

export const buildPreviewMessage = (conf, sampleHeaders = []) => {
  const catLabel = conf.category ? `[${conf.category}] ` : '';
  const name = conf.name?.trim() || '프로그램명을 입력하세요';
  const cap = Number(conf.capacity) || 0;
  const count = Number(conf.applicantCount) || 1;
  const lines = [`🔔 *${catLabel}${name}* 새로운 신청자가 등록되었습니다!`];

  if (cap > 0) {
    let capStatus = '';
    if (count === cap) capStatus = ' 🎯 *정원 마감!*';
    else if (count > cap) capStatus = ' 🚨 *정원 초과!*';
    lines.push(`👥 신청 현황: *${count}명 / 정원 ${cap}명*${capStatus}`);
  } else {
    lines.push(`👥 누적 신청자: *${count}명*`);
  }

  if (conf.customMessage?.trim()) {
    lines.push(`📌 ${conf.customMessage.trim()}`);
  }

  lines.push('');

  const headers = sampleHeaders.length > 0
    ? sampleHeaders.slice(0, 5)
    : ['타임스탬프', '성명', '연락처', '참여 희망일'];

  const sampleValues = {
    '타임스탬프': `${getTodayKst()} 14:30:00`,
    '성명': '홍길동',
    '이름': '홍길동',
    '연락처': '010-1234-5678',
    '전화번호': '010-1234-5678',
    '참여 희망일': getTodayKst(),
  };

  headers.forEach((h) => {
    if (!h) return;
    lines.push(`• ${h}: ${sampleValues[h] || '(응답 내용)'}`);
  });

  return lines.join('\n');
};

export const exportApplicantsToCsv = (programName, headers, applicants) => {
  const escapeCell = (val) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvHeader = ['순번', '알림상태', ...headers].map(escapeCell).join(',');
  const csvRows = applicants.map((item, index) => {
    const cols = [
      index + 1,
      item.notified ? '발송완료' : '미발송',
      ...headers.map((_, colIdx) => item.values?.[colIdx] ?? ''),
    ];
    return cols.map(escapeCell).join(',');
  });

  // UTF-8 BOM 포함 → 한글 엑셀에서 깨짐 없이 열림
  const bom = '\uFEFF';
  const csvContent = bom + [csvHeader, ...csvRows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = (programName || 'program').replace(/[\\/:*?"<>|]/g, '_');
  link.href = url;
  link.download = `${safeName}_신청자목록_${getTodayKst()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
