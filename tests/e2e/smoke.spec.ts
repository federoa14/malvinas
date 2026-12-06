import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { preview } from 'vite';

/**
 * Humo e2e en Chromium real. `playwright` ya esta instalado en el entorno (no se descarga nada);
 * se carga con require para no depender de un paquete del proyecto. Requiere `vite build` previo (npm run e2e).
 * WebGL por software (swiftshader): lento pero suficiente para ver la escena.
 */
const require = createRequire(import.meta.url);
const { chromium } = require('playwright') as { chromium: any };

// Las capturas solo reescriben docs/screenshots (versionado) con UPDATE_SCREENSHOTS=1; si no, van a un directorio temporal.
const SHOTS = process.env.UPDATE_SCREENSHOTS === '1'
  ? resolve(__dirname, '../../docs/screenshots')
  : join(tmpdir(), 'malvinas-air-war-shots');
const ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

let server: Awaited<ReturnType<typeof preview>>;
let browser: any;
let base = '';

beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  base = server.resolvedUrls!.local[0].replace(/\/$/, '');
  browser = await chromium.launch({ headless: true, args: ARGS });
});

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((r) => server.httpServer.close(() => r()));
});

async function open(query: string) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e: Error) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m: any) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  await page.goto(`${base}/${query}`, { waitUntil: 'load' });
  return { ctx, page, errors };
}

const snap = (page: any): Promise<any> => page.evaluate(() => (window as any).__game);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('humo e2e', () => {
  it('test_arranca_y_muestra_briefing', async () => {
    const { ctx, page, errors } = await open('?debug');
    await page.waitForSelector('#briefing', { timeout: 30_000 });
    const text = await page.textContent('#briefing');
    expect(text).toContain('Misión San Carlos');
    expect(text).toContain('ficticia');
    expect((await snap(page)).phase).toBe('briefing');
    await page.screenshot({ path: `${SHOTS}/01-briefing.png` });
    expect(errors).toEqual([]);
    await ctx.close();
  });

  it('sin ?debug no se expone window.__game', async () => {
    const { ctx, page } = await open('');
    await page.waitForSelector('#briefing');
    expect(await page.evaluate(() => '__game' in window)).toBe(false);
    await ctx.close();
  });

  it('el briefing da paso al alistamiento con alarma activa y HUD', async () => {
    const { ctx, page, errors } = await open('?debug');
    await page.waitForSelector('#briefing');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => (window as any).__game?.phase === 'alistamiento', null, { timeout: 30_000 });
    expect(await page.$('#briefing')).toBeNull();
    const s = await snap(page);
    expect(s.alarm).toBe(true);
    expect(await page.textContent('#hud')).toContain('Alistamiento');
    expect(errors).toEqual([]);
    await ctx.close();
  });

  it('test_pausa_al_perder_foco_no_acumula_tiempo (blur, visibilidad, P y Escape)', async () => {
    const { ctx, page, errors } = await open('?debug&spawn=approach');
    await page.waitForFunction(() => (window as any).__game?.time > 0.3, null, { timeout: 60_000 });

    // blur: pausa y el tiempo de simulacion no avanza
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await sleep(300);
    const t0 = (await snap(page)).time;
    expect((await snap(page)).paused).toBe(true);
    await sleep(1500);
    const t1 = await snap(page);
    expect(t1.time).toBe(t0);
    expect(await page.isVisible('#hud-pause')).toBe(true);

    // un segundo blur estando en pausa no reanuda
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await sleep(300);
    expect((await snap(page)).paused).toBe(true);

    // P reanuda, sin salto grande de tiempo
    await page.keyboard.press('KeyP');
    await page.waitForFunction(() => (window as any).__game?.paused === false);
    const resumeAt = Date.now();
    await page.waitForFunction((t: number) => (window as any).__game?.time > t, t0 + 0.2, { timeout: 60_000 });
    const t2 = (await snap(page)).time;
    // la escala es x20 en 'ingreso': el avance maximo es (tiempo real transcurrido + un cuadro) * 20
    expect(t2 - t0).toBeLessThanOrEqual(((Date.now() - resumeAt) / 1000 + 0.2) * 20 + 1);

    // visibilitychange (oculta) tambien pausa
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await sleep(300);
    const t3 = (await snap(page)).time;
    expect((await snap(page)).paused).toBe(true);
    await sleep(1000);
    expect((await snap(page)).time).toBe(t3);
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); });

    // Escape alterna (reanuda) y de nuevo (pausa)
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => (window as any).__game?.paused === false);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => (window as any).__game?.paused === true);

    // cambiar el tamano de la ventana MIENTRAS SE JUEGA pausa: el tiempo de simulacion deja de avanzar
    await page.keyboard.press('Escape'); // reanuda
    await page.waitForFunction(() => (window as any).__game?.paused === false);
    const tPlay = (await snap(page)).time;
    await page.waitForFunction((t: number) => (window as any).__game?.time > t, tPlay + 0.1, { timeout: 60_000 });
    await page.setViewportSize({ width: 900, height: 700 });
    await page.waitForFunction(() => (window as any).__game?.paused === true, null, { timeout: 30_000 });
    expect(await page.isVisible('#hud-pause')).toBe(true);
    expect(await page.textContent('#hud-pause')).toMatch(/PAUSA/);
    await sleep(300);
    const t5 = (await snap(page)).time;
    await sleep(1500);
    expect((await snap(page)).time).toBe(t5);
    await page.setViewportSize({ width: 1280, height: 720 }); // otro cambio estando en pausa: sigue en pausa, sin salto
    await sleep(500);
    expect((await snap(page)).paused).toBe(true);
    expect((await snap(page)).time).toBe(t5);
    await page.keyboard.press('KeyP'); // se reanuda con P, sin salto de tiempo
    await page.waitForFunction(() => (window as any).__game?.paused === false);
    expect((await snap(page)).time - t5).toBeLessThan(2.5 * 20);
    expect(errors).toEqual([]);
    await ctx.close();
  });

  it('capturas: cabina y vista externa sobre el Estrecho (WebGL por software)', async () => {
    const { ctx, page, errors } = await open('?debug&spawn=ships');
    await page.waitForFunction(() => (window as any).__game?.webgl === true, null, { timeout: 30_000 });
    await page.waitForFunction(() => (window as any).__game?.time > 0.2, null, { timeout: 60_000 });
    await page.keyboard.press('KeyP'); // congela la simulacion para una captura estable (la escena sigue dibujandose)
    await page.waitForFunction(() => (window as any).__game?.paused === true);
    await page.addStyleTag({ content: '#hud-pause{display:none !important}' }); // la captura no lleva el velo de pausa
    await sleep(1500);
    expect((await snap(page)).cameraMode).toBe('chase'); // la camara externa es la de arranque
    await sleep(500);
    await page.screenshot({ path: `${SHOTS}/03-vista-externa.png` });
    await page.keyboard.press('KeyC');
    await page.waitForFunction(() => (window as any).__game?.cameraMode === 'cockpit');
    await sleep(1500);
    await page.screenshot({ path: `${SHOTS}/02-cabina.png` });
    expect((await snap(page)).phase).not.toBe('fin');
    expect(errors).toEqual([]);
    await ctx.close();
  });

  it('captura: buque a corta distancia', async () => {
    const { ctx, page, errors } = await open('?debug&spawn=close');
    await page.waitForFunction(() => (window as any).__game?.webgl === true, null, { timeout: 30_000 });
    await page.waitForFunction(() => (window as any).__game?.time > 0.1, null, { timeout: 60_000 });
    await page.keyboard.press('KeyP');
    await page.waitForFunction(() => (window as any).__game?.paused === true);
    await page.addStyleTag({ content: '#hud-pause{display:none !important}' });
    await sleep(1500);
    await page.screenshot({ path: `${SHOTS}/04-buque-cercano.png` });
    expect(errors).toEqual([]);
    await ctx.close();
  });

  it('capturas a ancho de telefono: la ayuda no tapa los instrumentos', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.goto(`${base}/?debug&spawn=ships`, { waitUntil: 'load' });
    await page.waitForFunction(() => (window as any).__game?.time > 0.1, null, { timeout: 60_000 });
    await page.keyboard.press('KeyP');
    await page.addStyleTag({ content: '#hud-pause{display:none !important}' });
    await sleep(800);
    expect(await page.isVisible('#cockpit .help')).toBe(false);
    await page.screenshot({ path: `${SHOTS}/05-cabina-telefono.png` });
    await ctx.close();
  });
});
