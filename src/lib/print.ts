/**
 * Opens the print window with one picture on each sheet. Resolves when it closes.
 * Wide pictures come here turned on their side: a sheet cannot have a direction of its own,
 * because Chromium measures all of them by the first.
 */
export async function printSheets(urls: string[], margin: 'none' | 'some') {
  const host = document.createElement('div');
  host.className = `print ${margin}`;
  const pictures = urls.map((url) => {
    const picture = new Image();
    picture.src = url;
    return picture;
  });
  host.append(...pictures);
  document.body.append(host);
  try {
    // A picture that is not decoded yet would print as a blank sheet
    for (const picture of pictures) await picture.decode();
    const closed = new Promise((done) => addEventListener('afterprint', done, { once: true }));
    window.print();
    await closed;
  } finally {
    host.remove();
  }
}
