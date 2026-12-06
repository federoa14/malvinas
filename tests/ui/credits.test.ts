// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CREDITS_TEXT, renderCredits } from '../../src/ui/credits';

const EXPECTED =
  'Respeto, honor y gloria para cada uno de los 649 soldados argentinos que perdieron la vida en las islas, y para cada uno de quienes perdieron la vida después en el continente.';

const setReducedMotion = (reduce: boolean) => {
  window.matchMedia = ((q: string) => ({
    matches: reduce && q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {},
    addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
};
const key = (code: string) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true }));

beforeEach(() => { document.body.innerHTML = ''; document.head.innerHTML = ''; setReducedMotion(false); });

describe('créditos', () => {
  it('test_texto_de_creditos_exacto', () => {
    expect(CREDITS_TEXT).toBe(EXPECTED);
  });
  it('el DOM contiene exactamente ese texto en un solo elemento, como nodo de texto', () => {
    renderCredits();
    const root = document.querySelector('[role="dialog"]')!;
    expect(root.getAttribute('aria-label')).toBe('Créditos');
    const el = root.querySelector('.credits-text')!;
    expect(el.textContent).toBe(EXPECTED);
    expect(el.children.length).toBe(0);
    expect(el.firstChild!.nodeType).toBe(Node.TEXT_NODE);
    expect(root.textContent!.split(EXPECTED).length).toBe(2);
  });
  it('Escape y Enter cierran y llaman onClose una vez', () => {
    for (const code of ['Escape', 'Enter']) {
      const onClose = vi.fn();
      renderCredits(document.body, onClose);
      key(code); key(code);
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    }
  });
  it('el botón cierra y es enfocable', () => {
    const onClose = vi.fn();
    renderCredits(document.body, onClose);
    const btn = document.querySelector('button') as HTMLButtonElement;
    expect(document.activeElement).toBe(btn);
    btn.click();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
  it('renderizar dos veces no duplica', () => {
    renderCredits(); renderCredits();
    expect(document.querySelectorAll('[role="dialog"]').length).toBe(1);
    expect(document.querySelectorAll('style').length).toBe(1);
  });
  it('dispose limpia nodo, estilo y listeners', () => {
    const onClose = vi.fn();
    const dispose = renderCredits(document.body, onClose);
    dispose();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelectorAll('style').length).toBe(0);
    key('Escape');
    expect(onClose).not.toHaveBeenCalled();
  });
  it('con movimiento reducido no hay animación', () => {
    setReducedMotion(true);
    renderCredits();
    expect(document.querySelector('style')!.textContent).not.toMatch(/animation|@keyframes/);
  });
  it('sin movimiento reducido hay fade-in lento', () => {
    renderCredits();
    expect(document.querySelector('style')!.textContent).toMatch(/@keyframes/);
  });
});
