import { describe, expect, it, vi } from 'vitest';
import type { PdfApi, PdfFileAnswer, PdfMetaAnswer } from '@/core/api/pdf-api';
import { messages } from '@/core/i18n/messages.pt-BR';
import type { FileSaver } from './file-saver';
import { downloadWeekPdf } from './pdf-download';

vi.mock('expo-file-system', () => ({ File: class {}, Paths: {} }));
vi.mock('expo-sharing', () => ({ isAvailableAsync: async () => false, shareAsync: async () => undefined }));

const VERSION = '00000000-0000-7000-8000-000000000800';
function doubles(meta: PdfMetaAnswer, file: PdfFileAnswer = { ok: true, bytes: new Uint8Array([37, 80, 68, 70]).buffer, fileName: 'Aluno_Exemplo_Sem_3.pdf' }) {
  const api: PdfApi = { meta: vi.fn(async () => meta), file: vi.fn(async () => file) };
  const saver: FileSaver = { save: vi.fn(async () => undefined) };
  return { api, saver };
}

describe('critério 14: PDF da semana', () => {
  it('com meta ready baixa e salva com o nome do Content-Disposition', async () => {
    const d = doubles({ status: 'ready' });
    expect(await downloadWeekPdf(d, VERSION)).toEqual({ ok: true });
    expect(d.saver.save).toHaveBeenCalledWith(expect.any(ArrayBuffer), 'Aluno_Exemplo_Sem_3.pdf', 'application/pdf');
  });

  it.each(['none', 'pending', 'rendering', 'failed', 'qa_failed'] as const)('com %s não baixa nem salva', async (status) => {
    const d = doubles({ status });
    expect(await downloadWeekPdf(d, VERSION)).toEqual({ ok: false, message: messages.training.pdf.notReady });
    expect(d.api.file).not.toHaveBeenCalled();
    expect(d.saver.save).not.toHaveBeenCalled();
  });

  it('sem internet não salva e mostra a mensagem de sem internet', async () => {
    const d = doubles({ status: 'network' });
    const result = await downloadWeekPdf(d, VERSION);
    expect(result).toEqual({ ok: false, message: `${messages.state.offline} ${messages.training.pdf.offline}` });
    expect(d.saver.save).not.toHaveBeenCalled();
  });

  it('bytes de erro nunca viram PDF', async () => {
    const d = doubles({ status: 'ready' }, { ok: false, offline: false });
    expect((await downloadWeekPdf(d, VERSION)).ok).toBe(false);
    expect(d.saver.save).not.toHaveBeenCalled();
  });
});
