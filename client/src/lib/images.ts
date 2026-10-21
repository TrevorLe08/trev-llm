// Images this app serves itself (uploads) or carries inline. Anything else in an AI answer is a request to another
// site, which a prompt injection can use to smuggle data out in the URL, so those load only when clicked.
export const isOwnImage = (src: string) => /^\/api\/uploads\/[\w-]+$/.test(src) || /^\/help-img\/[\w-]+\.png$/.test(src) || /^data:image\//i.test(src);

export const hostOf = (src: string) => {
  try {
    return new URL(src).host;
  } catch {
    return 'another site';
  }
};
