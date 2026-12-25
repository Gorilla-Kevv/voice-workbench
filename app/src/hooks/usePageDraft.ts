import { useCallback, useEffect, useRef, useState } from 'react';

const DRAFT_PREFIX = 'vw:draft:';

function readDraft<T extends Record<string, unknown>>(storageKey: string, defaults: T): T {
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;
    return { ...defaults, ...(parsed as Partial<T>) };
  } catch {
    return defaults;
  }
}

/**
 * 页面表单草稿暂存（基于 sessionStorage）。
 *
 * 与 `App.tsx` 的页面 keep-alive 互补：
 * - 切页靠 keep-alive 保留全部运行时状态（包括 File 引用、滚动位置、结果栈）；
 * - 本 hook 再把可序列化表单字段写入 sessionStorage，刷新浏览器后仍能找回。
 */
export function usePageDraft<T extends Record<string, unknown>>(key: string, defaults: T) {
  const storageKey = `${DRAFT_PREFIX}${key}`;
  const defaultsRef = useRef(defaults);
  const [draft, setDraft] = useState<T>(() => readDraft(storageKey, defaults));

  useEffect(() => {
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
      // 隐私模式或配额受限时忽略，不影响页面正常运行
    }
  }, [storageKey, draft]);

  const setField = useCallback(<K extends keyof T>(field: K, value: T[K] | ((prev: T[K]) => T[K])) => {
    setDraft((prev) => {
      const next =
        typeof value === 'function' ? (value as (prevValue: T[K]) => T[K])(prev[field]) : value;
      if (Object.is(prev[field], next)) return prev;
      return { ...prev, [field]: next };
    });
  }, []);

  const patch = useCallback((partial: Partial<T>) => {
    setDraft((prev) => ({ ...prev, ...partial }));
  }, []);

  const reset = useCallback(() => {
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
    setDraft(defaultsRef.current);
  }, [storageKey]);

  return { draft, setField, patch, reset };
}
