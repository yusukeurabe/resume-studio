(function (root, factory) {
  const photo = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = photo;
  else (root.ResumeStudio = root.ResumeStudio || {}).Photo = photo;
})(globalThis, function (root) {
  'use strict';

  function decode(source) {
    return new Promise((resolve, reject) => {
      const image = new root.Image();
      image.onload = () => image.naturalWidth && image.naturalHeight
        ? resolve(image) : reject(new Error('写真のサイズを確認できません。'));
      image.onerror = () => reject(new Error('写真を読み込めません。JPEG または PNG を選択してください。'));
      image.src = source;
    });
  }

  function canvas(width, height) {
    const result = root.document.createElement('canvas');
    result.width = width;
    result.height = height;
    return result;
  }

  async function validateDataUrl(dataUrl) {
    if (typeof dataUrl !== 'string' || !/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl)) throw new Error('写真の形式が不正です。');
    const bytes = root.atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
    const signature = dataUrl.startsWith('data:image/png;') ? '\x89PNG\r\n\x1a\n' : '\xff\xd8\xff';
    if (!bytes.startsWith(signature)) throw new Error('写真の形式と画像データが一致しません。');
    await decode(dataUrl);
  }

  async function read(file) {
    if (!file || !['image/jpeg', 'image/png'].includes(file.type)) throw new Error('JPEG または PNG の写真を選択してください。');
    const url = root.URL.createObjectURL(file);
    try {
      const image = await decode(url);
      const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
      const output = canvas(Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale)));
      output.getContext('2d').drawImage(image, 0, 0, output.width, output.height);
      return { dataUrl: output.toDataURL(file.type, 0.9), width: output.width, height: output.height };
    } finally { root.URL.revokeObjectURL(url); }
  }

  async function crop(photo, { x, y, zoom }) {
    if (![x, y, zoom].every(Number.isFinite) || x < 0 || x > 1 || y < 0 || y > 1 || zoom < 1 || zoom > 3) throw new Error('切り抜き位置・拡大率が範囲外です。');
    if (!photo || !/^data:image\/(jpeg|png);base64,/.test(photo.dataUrl)) throw new Error('写真の形式が不正です。');
    const image = await decode(photo.dataUrl);
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    const cropWidth = Math.min(width, height * 3 / 4) / zoom;
    const cropHeight = cropWidth * 4 / 3;
    const output = canvas(600, 800);
    output.getContext('2d').drawImage(image, (width - cropWidth) * x, (height - cropHeight) * y, cropWidth, cropHeight, 0, 0, 600, 800);
    return { dataUrl: output.toDataURL('image/png'), width: 600, height: 800 };
  }

  return { read, crop, validateDataUrl };
});
