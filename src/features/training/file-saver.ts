import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

/** Salva um arquivo baixado. Web: link com `download`. Aparelho: `expo-file-system` e a folha de compartilhar. Teste: dublê. */
export interface FileSaver {
  save(bytes: ArrayBuffer, fileName: string, mime: string): Promise<void>;
}

const webSaver: FileSaver = {
  async save(bytes, fileName, mime) {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1_000);
    }
  },
};

const deviceSaver: FileSaver = {
  async save(bytes, fileName, mime) {
    const file = new File(Paths.cache, fileName);
    if (file.exists) file.delete();
    file.create();
    file.write(new Uint8Array(bytes));
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: mime, UTI: 'com.adobe.pdf' });
  },
};

export const fileSaver: FileSaver = Platform.OS === 'web' ? webSaver : deviceSaver;
