import QRCode from "qrcode";

export async function receiptPng(input: {
  photoUrl: string | null;
  name: string;
  cui: string;
  pante: string;
  madurez: string;
  sacos: number;
  libras: number;
  pay: number | null;
  number: number;
  when: string;
  link: string;
}): Promise<Blob> {
  const qr = await QRCode.toDataURL(input.link, { margin: 1, width: 280 });
  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = 1100;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo armar el recibo");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#1c1917";
  ctx.font = "600 42px sans-serif";
  ctx.fillText("Finca Nueva Esperanza", 40, 70);
  ctx.font = "28px sans-serif";
  ctx.fillText("Guardado en el teléfono", 40, 120);
  if (input.photoUrl) {
    const img = await loadImage(input.photoUrl);
    ctx.drawImage(img, 40, 150, 220, 220);
  }
  ctx.font = "600 36px sans-serif";
  ctx.fillText(input.name, 290, 210);
  ctx.font = "28px sans-serif";
  ctx.fillText(input.cui || "", 290, 260);
  const lines = [
    input.pante,
    input.madurez,
    `${input.sacos} sacos`,
    `${input.libras.toFixed(2)} lb`,
    input.pay == null ? "" : `Q${input.pay.toFixed(2)}`,
    `Recibo ${input.number}`,
    input.when,
  ].filter(Boolean);
  lines.forEach((line, index) => ctx.fillText(line, 40, 430 + index * 48));
  const qrImg = await loadImage(qr);
  ctx.drawImage(qrImg, 500, 760, 240, 240);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("No se pudo armar el recibo");
  return blob;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo leer la foto"));
    img.src = src;
  });
}
