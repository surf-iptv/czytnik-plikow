'use strict';

/**
 * Najprostszy PDF: jeden obraz JPEG na stronę. Każda strona jest od razu oddawana do write(),
 * więc w pamięci jest najwyżej jedna – niezależnie od długości dokumentu.
 */
class ImagePdf {
  constructor(write) {
    this.write = write;
    this.pos = 0;
    this.offsets = [];
    this.pages = [];
    this.started = false;
  }
  async put(...parts) {
    const b = new Blob(parts);
    this.pos += b.size;
    await this.write(b);
  }
  async obj(n, ...parts) {
    this.offsets[n] = this.pos;
    await this.put(`${n} 0 obj\n`, ...parts, '\nendobj\n');
  }
  async addPage(jpeg, w, hgt, ptW, ptH) {
    if (!this.started) { this.started = true; await this.put('%PDF-1.4\n'); }
    const n = 3 + this.pages.length * 3; // 1 – katalog, 2 – lista stron
    const [W, H] = [ptW.toFixed(2), ptH.toFixed(2)];
    const draw = `q ${W} 0 0 ${H} 0 0 cm /I Do Q`;
    await this.obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /I ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    await this.obj(n + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    await this.obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${hgt} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>\nstream\n`, jpeg, '\nendstream');
    this.pages.push(n);
  }
  async end() {
    await this.obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    await this.obj(2, `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((n) => n + ' 0 R').join(' ')}] >>`);
    const xref = this.pos, size = this.offsets.length;
    const rows = this.offsets.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
    await this.put(`xref\n0 ${size}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  }
}
