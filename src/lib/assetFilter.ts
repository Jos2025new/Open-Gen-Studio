/** What the Library & Uploads list: sketches, masks and 3D view captures are working copies. */
export const isListed = (a: { origin: string }): boolean =>
  a.origin !== 'sketch' && a.origin !== 'mask' && a.origin !== 'view3d';
