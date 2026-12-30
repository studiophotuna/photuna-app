// src/services/operatorActions.js
//
// Things only an operator may do on a running booth, offered after the
// operator exit's password check (hold the top-left corner, or Esc). A screen
// registers an action while it applies, e.g. the payment screen offers
// "Mark this payment as paid" while a bill acceptor is taking the payment, so
// a jammed acceptor never strands a guest, and guests never see a button.

const actions = new Map();
const subscribers = new Set();

function notify() {
  const list = getOperatorActions();
  for (const fn of subscribers) {
    try { fn(list); } catch {}
  }
}

/**
 * action: { id, label, description?, run }  — description may be a function,
 * so it can show live values (e.g. how much was inserted). Returns a function
 * that removes the action.
 */
export function registerOperatorAction(action) {
  actions.set(action.id, action);
  notify();
  return () => {
    if (actions.get(action.id) === action) {
      actions.delete(action.id);
      notify();
    }
  };
}

export function getOperatorActions() {
  return [...actions.values()];
}

export function onOperatorActions(fn) {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}
