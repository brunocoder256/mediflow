'use client';

import * as React from 'react';

export interface ToastActionButton {
  label: string;
  onClick: () => void;
}

export interface Toast {
  id: string;
  title?: string;
  description?: string;
  variant?: 'default' | 'success' | 'error' | 'warning';
  // 0 (or negative) keeps the toast on screen until dismissed — useful with an action.
  duration?: number;
  action?: ToastActionButton;
}

interface ToastState {
  toasts: Toast[];
}

type ToastAction =
  | { type: 'ADD'; toast: Toast }
  | { type: 'REMOVE'; id: string };

function toastReducer(state: ToastState, action: ToastAction): ToastState {
  switch (action.type) {
    case 'ADD':
      return { ...state, toasts: [...state.toasts, action.toast] };
    case 'REMOVE':
      return {
        ...state,
        toasts: state.toasts.filter((t) => t.id !== action.id),
      };
    default:
      return state;
  }
}

interface ToastContextValue {
  toasts: Toast[];
  toast: (props: Omit<Toast, 'id'>) => string;
  dismiss: (id: string) => void;
}

const ToastContext = React.createContext<ToastContextValue>({
  toasts: [],
  toast: () => '',
  dismiss: () => {},
});

let idCounter = 0;

function generateId(): string {
  return `toast-${++idCounter}-${Date.now()}`;
}

const TITLE_RULES: Array<[RegExp,string]> = [
  [/(^error$|something needs your attention|something went wrong|unexpected error)/i, "Let's check that"],
  [/sign.?in failed/i, "Sign-in needs another try"],
  [/notification permission denied/i, "Notifications are turned off"],
  [/^test notification failed$/i, "Test notification wasn't sent"],
  [/^upgrade request failed$/i, "Upgrade request wasn't sent"],
  [/access denied|permission denied/i, "This action isn't available"],
  [/^action failed$/i, "That change didn't go through"],
  [/^failed to load|^unable to load/i, "We couldn't load this right now"],
  [/^failed\b|^we couldn.t\b|^could not\b/i, "We couldn't finish that"],
  [/invalid passcode|passcode rejected/i, "Check your passcode"],
  [/^couldn.t save passcode$|^could not enable notifications$|^could not disable notifications$|^could not save notification preference$|^could not send test notification$/i, "That change wasn't saved"],
  [/offline access unavailable/i, "Offline access isn't ready"],
  [/expired|subscription over/i, "Plan renewal needed"],
  [/^(blocked|suspended)$/i, "Account paused"],
  [/^invalid\b/i, "Check that detail"],
  [/^required\b/i, "One detail is needed"],
  [/^cannot\b|^can't\b/i, "That isn't available right now"],
];

const DESCRIPTION_RULES: Array<[RegExp,string]> = [
  [/subscription over|subscription.*expired|trial.*expired|plan.*expired/i, "Your plan needs renewal. Complete payment or contact MediFlow IQ to continue."],
  [/push is not configured/i, "Notifications aren't set up on this account yet. Ask your administrator to finish the setup."],
  [/push service rejected the message/i, "The test notification didn't go through. Try turning notifications off and on again."],
  [/invalid login credentials|invalid email or password/i, "The email or password doesn't match. Check them and try again."],
  [/email not confirmed/i, "Confirm your email address, then sign in again."],
  [/too many requests|rate limit/i, "There were too many attempts. Wait a moment and try again."],
  [/failed to fetch|network error|load failed|fetch failed/i, "The connection is unavailable right now. Your work is safe; please try again shortly."],
  [/insufficient.*stock|out of stock/i, "There isn't enough stock for this quantity. Reduce the quantity or choose another batch."],
  [/expired.*(stock|batch|product|item)|(stock|batch|product|item).*expired/i, "This item is past its expiry date and can't be sold. Choose another batch or product."],
  [/cash session/i, "Open a cash session first, then complete this sale."],
  [/duplicate|already exists/i, "This record is already saved. Check the list before adding it again."],
  [/not found/i, "We couldn't find that record. Refresh the list and try again."],
  [/cannot deactivate a system role/i, "System roles stay active. Create a custom role if you need different access."],
  [/reassign users before deactivating this role/i, "Move the users to another role first, then deactivate this one."],
  [/full name is required/i, "Add the full name to continue."],
  [/enter a valid email address/i, "Enter an email address in the format name@example.com."],
  [/use exactly 4 digits|invalid passcode/i, "Use exactly four digits."],
  [/passcodes don.t match/i, "The two passcodes don't match. Enter the same four digits twice."],
  [/offline access is restricted to the account/i, "Offline access is linked to the account that set the passcode on this device."],
  [/not linked to a verified account/i, "Use the verified account that set up offline access on this device."],
  [/account identity could not be established/i, "Sign in once while online to link this device, then try offline access again."],
  [/sign.?in failed/i, "We couldn't sign you in. Check your email and password, then try again."],
  [/an unexpected error occurred|something went wrong/i, "We couldn't complete this just now. Please try again."],
  [/^no branch\b/i, "Choose a branch to continue."],
  [/^no movements$/i, "There are no stock movements for this item yet."],
];

function friendlyTitle(title: string, description: string, variant?: Toast['variant']): string | undefined {
  const source = title.trim();
  if (source) {
    for (const [pattern, replacement] of TITLE_RULES) {
      if (pattern.test(source)) return replacement;
    }
    return source;
  }
  if (variant === 'error') return "Let's check that";
  if (variant === 'warning') return 'Quick note';
  if (variant === 'success') return 'All set';
  if (description.trim()) return 'Good to know';
  return undefined;
}

function friendlyDescription(description?: string, title?: string): string | undefined {
  const text = (description || '').trim() || (title || '').trim();
  if (!text) return undefined;
  const lower = text.toLowerCase();
  for (const [pattern, replacement] of DESCRIPTION_RULES) {
    if (pattern.test(lower)) return replacement;
  }
  return text
    .replace(/^error:\s*/i, '')
    .replace(/^failed to (.+)$/i, "We couldn't $1. Please try again.")
    .replace(/^unable to (.+)$/i, "We couldn't $1. Please try again.")
    .replace(/^(.+?) required$/i, "Add $1 to continue.")
    .replace(/^invalid (.+)$/i, "Check the $1 and try again.")
    .replace(/^something went wrong\.?$/i, "We couldn't complete this just now. Please try again.");
}

function friendlyToast(props: Omit<Toast,'id'>): Omit<Toast,'id'> {
  const title = props.title?.trim() || '';
  const description = props.description?.trim() || '';
  return {
    ...props,
    title: friendlyTitle(title, description, props.variant),
    description: friendlyDescription(description, title),
  };
}

function classifyAlert(message: string): { title: string; variant: Toast['variant'] } {
  const text = message.trim();
  const lower = text.toLowerCase();

  if (!text) return { title: "Let's check that", variant: 'error' };
  if (/^(offline|queued|pending)\b/.test(lower)) return { title: 'Saved on this device', variant: 'warning' };
  if (/(fail|error|invalid|required|unauthori[sz]ed|forbidden|cannot|can't|could not|unable|not found|missing|denied|rejected|expired|too large|not allowed|no branch)/.test(lower)) {
    return { title: "Let's check that", variant: 'error' };
  }
  if (/(queued|pending|approval|variance|already|limit|warning|review|attention)/.test(lower)) {
    return { title: 'Quick note', variant: 'warning' };
  }
  if (/(success|saved|created|recorded|updated|deleted|imported|synced|welcome|approved|paid|completed|duplicated|found|done)/.test(lower)) {
    return { title: 'All set', variant: 'success' };
  }
  return { title: 'Good to know', variant: 'default' };
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = React.useReducer(toastReducer, { toasts: [] });

  const dismiss = React.useCallback((id: string) => {
    dispatch({ type: 'REMOVE', id });
  }, []);

  const toast = React.useCallback(
    (props: Omit<Toast, 'id'>) => {
      const id = generateId();
      const duration = props.duration ?? 5000;
      dispatch({ type: 'ADD', toast: { ...friendlyToast(props), id } });
      if (duration > 0) setTimeout(() => dismiss(id), duration);
      return id;
    },
    [dismiss]
  );

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const originalAlert = window.alert;
    window.alert = (message?: unknown) => {
      const description = typeof message === 'string' ? message : String(message ?? '');
      const { title, variant } = classifyAlert(description);
      toast({ title, description: description || undefined, variant, duration: variant === 'error' ? 6500 : 4500 });
    };
    return () => {
      window.alert = originalAlert;
    };
  }, [toast]);

  return (
    <ToastContext.Provider value={{ toasts: state.toasts, toast, dismiss }}>
      {children}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = React.useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}
