import { getTodayDate } from './dateUtils.js';

/**
 * @param {string} type
 * @param {{ start?: string, end?: string, detail?: string, extension?: string }} [options]
 */
export function documentName(type, { start, end, detail, extension } = {}) {
  const period = start && end && start !== end ? `${start}_sd_${end}` : start || end || getTodayDate();
  const safeDetail = detail?.trim().replace(/[^\p{L}\p{N}-]+/gu, '_').replace(/^_+|_+$/g, '');
  const name = [type, safeDetail, period].filter(Boolean).join('_');
  return extension ? `${name}.${extension}` : name;
}

let restoreActiveTitle;

export function printDocument(name) {
  restoreActiveTitle?.();
  const previousTitle = document.title;
  const restoreTitle = () => {
    window.removeEventListener('afterprint', restoreTitle);
    if (document.title === name) document.title = previousTitle;
    restoreActiveTitle = undefined;
  };

  restoreActiveTitle = restoreTitle;
  window.addEventListener('afterprint', restoreTitle);
  document.title = name;

  try {
    window.print();
  } catch (error) {
    restoreTitle();
    throw error;
  }
}
