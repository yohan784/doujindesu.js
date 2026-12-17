// ==KonMik==
// @id          doujin-desu
// @name        DoujinDesu
// @type        comic
// @version     1.0.0
// @color       #E91E63
// @icon        https://doujin.desu.xxx/favicon.ico
// @referer     https://doujin.desu.xxx/
// ==/KonMik==

var KonmikExtension = {
  // ------------------------------------------------------------
  // GET LIST
  // page: number (mulai dari 1)
  // query: string (opsional, kata kunci pencarian)
  // ------------------------------------------------------------
  getList: async function (page, query) {
    const base = "https://doujin.desu.xxx";
    const p = page || 1;
    let url;

    if (query && query.trim().length > 0) {
      url = base + "/search?q=" + encodeURIComponent(query.trim()) + "&page=" + p;
    } else {
      url = base + "/manga?page=" + p;
    }

    const res = await fetch(url, {
      headers: {
        "Referer": base + "/",
        "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
      }
    });

    const html = await res.text();
    const items = [];

    // Pola umum: <a href="/manga/slug" ...> ... <img src="cover" ...> ... <h3>Judul</h3> ...
    // Neko coba beberapa pola sekaligus biar lebih tahan banting.
    const linkRegex = /<a[^>]+href=["']([^"']*\/manga\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let match;

    while ((match = linkRegex.exec(html)) !== null) {
      const rawUrl = match[1];
      const inner = match[2];

      // Ambil gambar cover
      const imgMatch = inner.match(/<img[^>]+src=["']([^"']+)["']/i);
      const cover = imgMatch ? imgMatch[1] : "";

      // Ambil judul: coba <h3>, <h2>, atau alt gambar
      let title = "";
      const h3 = inner.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
      if (h3) {
        title = h3[1].replace(/<[^>]+>/g, "").trim();
      } else {
        const alt = inner.match(/<img[^>]+alt=["']([^"']+)["']/i);
        title = alt ? alt[1].trim() : "";
      }

      if (!title) {
        // fallback: ambil dari slug URL
        const slug = rawUrl.split("/").filter(Boolean).pop() || "";
        title = slug.replace(/-/g, " ").replace(/\b\w/g, function (c) { return c.toUpperCase(); });
      }

      // Normalisasi URL
      const fullUrl = rawUrl.startsWith("http") ? rawUrl : base + rawUrl;

      items.push({
        title: title,
        url: fullUrl,
        cover: cover
      });
    }

    return items;
  },

  // ------------------------------------------------------------
  // GET DETAIL
  // url: string (URL halaman detail manga)
  // ------------------------------------------------------------
  getDetail: async function (url) {
    const base = "https://doujin.desu.xxx";

    const res = await fetch(url, {
      headers: {
        "Referer": base + "/",
        "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
      }
    });

    const html = await res.text();

    // Judul
    let title = "";
    const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    if (titleMatch) {
      title = titleMatch[1].replace(/<[^>]+>/g, "").trim();
    }

    // Deskripsi
    let description = "";
    const descMatch = html.match(/<div[^>]+class=["'][^"']*(?:description|synopsis|summary)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    if (descMatch) {
      description = descMatch[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    }

    // Daftar chapter: cari semua link yang mengarah ke /chapter/ atau /read/
    const chapters = [];
    const chapRegex = /<a[^>]+href=["']([^"']*(?:\/chapter\/|\/read\/)[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let chapMatch;

    while ((chapMatch = chapRegex.exec(html)) !== null) {
      const chapUrl = chapMatch[1];
      let chapTitle = chapMatch[2].replace(/<[^>]+>/g, "").trim();

      // Bersihkan judul chapter
      if (!chapTitle) {
        chapTitle = chapUrl.split("/").filter(Boolean).pop() || "Chapter";
      }

      // Hindari duplikat
      if (!chapters.some(function (c) { return c.url === chapUrl; })) {
        chapters.push({
          title: chapTitle,
          url: chapUrl.startsWith("http") ? chapUrl : base + chapUrl
        });
      }
    }

    // Urutkan chapter dari yang paling awal (Bab 1 / Chapter 1)
    // Neko coba ekstrak angka dari judul atau URL.
    chapters.sort(function (a, b) {
      const numA = extractChapterNumber(a.title) || extractChapterNumber(a.url);
      const numB = extractChapterNumber(b.title) || extractChapterNumber(b.url);
      return (numA || 0) - (numB || 0);
    });

    return {
      title: title,
      description: description,
      chapters: chapters
    };
  },

  // ------------------------------------------------------------
  // GET CHAPTER IMAGES (comic)
  // url: string (URL halaman chapter)
  // ------------------------------------------------------------
  getChapterImages: async function (url) {
    const base = "https://doujin.desu.xxx";

    const res = await fetch(url, {
      headers: {
        "Referer": base + "/",
        "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
      }
    });

    const html = await res.text();

    const images = [];

    // Cari semua <img> di dalam area konten chapter.
    // Neko saring gambar yang bukan ikon/avatar/ads.
    const imgRegex = /<img[^>]+src=["']([^"']+)["'][^>]*>/gi;
    let imgMatch;

    while ((imgMatch = imgRegex.exec(html)) !== null) {
      let src = imgMatch[1];

      // Skip gambar yang jelas-jelas bukan panel: ikon, avatar, logo, ads
      if (/\.(svg|gif)(\?|$)/i.test(src)) continue;
      if (/\/avatar\/|\/icon\/|\/logo\/|\/banner\/|\/ads\/|\/emoji\//i.test(src)) continue;

      // Normalisasi URL
      if (!src.startsWith("http")) {
        src = src.startsWith("//") ? "https:" + src : base + (src.startsWith("/") ? src : "/" + src);
      }

      // Hindari duplikat
      if (images.indexOf(src) === -1) {
        images.push(src);
      }
    }

    return images;
  }
};

// ------------------------------------------------------------
// Helper: ekstrak angka chapter dari string
// Contoh: "Chapter 12" -> 12, "Bab 3.5" -> 3.5
// ------------------------------------------------------------
function extractChapterNumber(text) {
  if (!text) return null;
  const m = text.match(/(?:chapter|bab|episode|eps|ch)[\s.\-_]*(\d+(?:\.\d+)?)/i);
  if (m) return parseFloat(m[1]);

  // fallback: angka terakhir di string
  const nums = text.match(/\d+(?:\.\d+)?/g);
  if (nums && nums.length > 0) {
    return parseFloat(nums[nums.length - 1]);
  }
  return null;
  }
