// #42 Task 8: "Convert to Hindi" and "Accept all conversions" in the review panel, with a stub model.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { createLinter } from '@/engine/linter';
import type { XlitModel } from '@/engine/xlit/transliterate';
import { SessionController } from '@/ui/state/sessionController';
import { defaultSettings } from '@/ui/state/settings';
import { noFiles, warmLinter } from './harness';
import { openAndWait, renderShell, reviewPanel } from './shell';

vi.mock('@tauri-apps/api/window', async () => (await import('./platformMocks')).tauriWindow);
vi.mock('@/ui/platform/files', async () => (await import('./platformMocks')).platformFiles);
vi.mock('@/ui/platform/linter', async () => (await import('./platformMocks')).platformLinter);
vi.mock('@/ui/platform/settings', async () => (await import('./platformMocks')).platformSettings);

const SPELLINGS: Record<string, string> = { kal: 'कल', hum: 'हम', bazaar: 'बाज़ार', gaye: 'गए', the: 'थे', mujhe: 'मुझे', nahi: 'नहीं', milo: 'मिलो' };
vi.mock('@/engine/xlit/transliterate', async (original) => ({
  ...(await original<typeof import('@/engine/xlit/transliterate')>()),
  transliterateWord: async (_model: XlitModel, word: string) => (SPELLINGS[word] ? [{ text: SPELLINGS[word], score: 0 }] : []),
}));

beforeAll(warmLinter);

function makeController() {
  const loadXlitModel = vi.fn(async () => ({}) as XlitModel);
  const controller = new SessionController({
    files: noFiles,
    createLinter: (variant, words) => createLinter(variant, words),
    saveSettings: async () => {},
    loadXlitModel,
    settings: { ...defaultSettings('en-US'), preset: 'business' },
  });
  return { controller, loadXlitModel };
}

const convertButton = () => within(reviewPanel()).queryByRole('button', { name: 'Convert to Hindi' });

describe('Convert to Hindi in the review panel', () => {
  it('English-only documents show no conversion action', async () => {
    const { controller, loadXlitModel } = makeController();
    renderShell(controller);
    await openAndWait(controller, () => controller.openText('We met at the market yesterday.'));
    expect(convertButton()).toBeNull();
    expect(loadXlitModel).not.toHaveBeenCalled();
  });

  it('converts, announces the result, and "Accept all conversions" applies them', async () => {
    const { controller } = makeController();
    renderShell(controller);
    await openAndWait(controller, () => controller.openText('kal hum bazaar gaye the.'));
    fireEvent.click(convertButton()!);
    await act(() => controller.conversions.settled());
    await waitFor(() => expect(document.querySelector('.app-header')!.textContent).toContain('1 sentence ready to review in Hindi'));
    fireEvent.click(within(reviewPanel()).getByRole('button', { name: 'Accept all conversions' }));
    const session = controller.getState().session!;
    expect(session.outputText(session.paragraphs()[0].id)).toBe('कल हम बाज़ार गए थे।');
    expect(within(reviewPanel()).queryByRole('button', { name: 'Accept all conversions' })).toBeNull();
  });
});

describe('the end of a run', () => {
  it('counts two sentences in the plural', async () => {
    const { controller } = makeController();
    renderShell(controller);
    await openAndWait(controller, () => controller.openText('kal hum bazaar gaye the. mujhe bazaar nahi milo.'));
    fireEvent.click(convertButton()!);
    await act(() => controller.conversions.settled());
    await waitFor(() => expect(document.querySelector('.app-header')!.textContent).toContain('2 sentences ready to review in Hindi'));
  });
});
