import type { PhotoSource, PickedPhoto } from './photo-source';

/**
 * Fonte de foto da exportação web, usada no teste de ponta a ponta: um `<input type=file>` escondido.
 * "Câmera" e "Galeria" abrem o mesmo seletor de arquivo. A câmera de verdade só é testada no aparelho.
 */
export class FakePhotoSource implements PhotoSource {
  pick(): Promise<PickedPhoto | null> {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/jpeg,image/png,image/webp';
      input.style.display = 'none';
      input.setAttribute('aria-label', 'Arquivo da foto');
      const done = (photo: PickedPhoto | null) => {
        input.remove();
        resolve(photo);
      };
      input.addEventListener('cancel', () => done(null));
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (!file) return done(null);
        const uri = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => done({ uri, width: image.naturalWidth, height: image.naturalHeight });
        image.onerror = () => {
          URL.revokeObjectURL(uri);
          done(null);
        };
        image.src = uri;
      });
      document.body.appendChild(input);
      input.click();
    });
  }
}
