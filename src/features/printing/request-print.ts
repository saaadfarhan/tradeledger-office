export function requestPrint() {
  document.body.classList.add("printing-document");
  const cleanup = () => document.body.classList.remove("printing-document");
  window.addEventListener("afterprint", cleanup, { once: true });
  window.setTimeout(async () => {
    const images = Array.from(
      document.querySelectorAll<HTMLImageElement>("#print-root img"),
    );
    await Promise.all(
      images.map((image) => image.decode().catch(() => undefined)),
    );
    window.print();
  }, 80);
  window.setTimeout(cleanup, 30_000);
}
