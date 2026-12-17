import type { PdfApi } from '@/core/api/pdf-api';
import { messages } from '@/core/i18n/messages.pt-BR';
import type { FileSaver } from './file-saver';

export type PdfResult = { ok: true } | { ok: false; message: string };

/** Baixa o PDF da semana. Precisa de internet. Só salva com o estado `ready` e com bytes de PDF. */
export async function downloadWeekPdf(d: { api: PdfApi; saver: FileSaver }, versionId: string): Promise<PdfResult> {
  const meta = await d.api.meta(versionId);
  if (meta.status === 'network') return { ok: false, message: `${messages.state.offline} ${messages.training.pdf.offline}` };
  if (meta.status !== 'ready') return { ok: false, message: meta.status === 'error' ? messages.state.error : messages.training.pdf.notReady };
  const file = await d.api.file(versionId);
  if (!file.ok) return { ok: false, message: file.offline ? `${messages.state.offline} ${messages.training.pdf.offline}` : messages.training.pdf.notReady };
  try {
    await d.saver.save(file.bytes, file.fileName, 'application/pdf');
  } catch {
    return { ok: false, message: messages.training.pdf.saveFailed };
  }
  return { ok: true };
}
