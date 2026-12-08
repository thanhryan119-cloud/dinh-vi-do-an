// Phân loại quán theo MÓN dựa vào tên quán, tag cuisine của OpenStreetMap và loại (types) của Google.
// Mỗi quán có thể thuộc nhiều món (vd "Bún riêu - Bún chả").

// Bỏ dấu tiếng Việt: "Bún Riêu" -> "bun rieu"
export function plain(s = '') {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

// Regex khớp nguyên từ (hỗ trợ chữ có dấu, \b của JS không làm được việc này)
const W = (src) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${src})(?![\\p{L}\\p{N}])`, 'iu');

// re: khớp trên tên CÓ dấu (viết thường) · pl: khớp trên tên KHÔNG dấu (chỉ dùng cho cụm không gây nhầm)
// cuisine: giá trị tag cuisine của OSM · g: Google place types · generic: chỉ áp dụng khi không khớp món cụ thể nào
export const DISHES = [
  { id: 'bun-rieu', name: 'Bún riêu', emoji: '🍅', re: W('bún riêu|riêu cua|bún mọc riêu'), pl: W('bun rieu|rieu cua') },
  { id: 'bun-cha', name: 'Bún chả', emoji: '🥢', re: W('bún chả'), pl: W('bun cha') },
  { id: 'bun-bo', name: 'Bún bò Huế', emoji: '🌶️', re: W('bún bò(?: huế)?|bún huế'), pl: W('bun bo hue|bun bo') },
  { id: 'bun-dau', name: 'Bún đậu mắm tôm', emoji: '🫘', re: W('bún đậu|bún mẹt|đậu mắm tôm'), pl: W('bun dau') },
  { id: 'bun-ca', name: 'Bún cá', emoji: '🐟', re: W('bún cá|bún chả cá|bánh đa cá'), pl: W('bun ca') },
  { id: 'bun-oc', name: 'Bún ốc', emoji: '🐌', re: W('bún ốc'), pl: W('bun oc') },
  { id: 'bun-thang', name: 'Bún thang', emoji: '🍲', re: W('bún thang'), pl: W('bun thang') },
  { id: 'bun-tron', name: 'Bún trộn / bún nem', emoji: '🥗', re: W('bún trộn|bún bò nam bộ|bún nem|bún thịt nướng|bún nem nướng'), pl: W('bun tron|bun bo nam bo|bun thit nuong') },
  { id: 'pho', name: 'Phở', emoji: '🍜', re: W('phở'), pl: W('pho bo|pho ga|pho cuon|pho xao'), cuisine: ['pho'] },
  { id: 'mien', name: 'Miến', emoji: '🍝', re: W('miến(?: lươn| gà| ngan| trộn)?'), pl: W('mien luon|mien ga|mien tron') },
  { id: 'mi-quang', name: 'Mì Quảng', emoji: '🍜', re: W('mì quảng|mỳ quảng'), pl: W('mi quang|my quang') },
  { id: 'mi-van-than', name: 'Mì vằn thắn / hoành thánh', emoji: '🥟', re: W('vằn thắn|hoành thánh|sủi cảo|wonton'), pl: W('van than|hoanh thanh|wonton|sui cao') },
  { id: 'hu-tieu', name: 'Hủ tiếu', emoji: '🍜', re: W('hủ tiếu|hủ tíu|hủ tiu'), pl: W('hu tieu|hu tiu') },
  { id: 'banh-canh', name: 'Bánh canh', emoji: '🍲', re: W('bánh canh'), pl: W('banh canh') },
  { id: 'banh-da', name: 'Bánh đa cua', emoji: '🦀', re: W('bánh đa cua|bánh đa'), pl: W('banh da cua') },
  { id: 'chao', name: 'Cháo', emoji: '🥣', re: W('cháo|súp'), pl: W('chao long|chao ga|chao suon') },
  { id: 'com-tam', name: 'Cơm tấm', emoji: '🍚', re: W('cơm tấm|cơm sườn'), pl: W('com tam|com suon') },
  { id: 'com-ga', name: 'Cơm gà', emoji: '🍗', re: W('cơm gà'), pl: W('com ga') },
  { id: 'com-rang', name: 'Cơm rang / cơm chiên', emoji: '🍳', re: W('cơm rang|cơm chiên|phở xào|mì xào'), pl: W('com rang|com chien') },
  { id: 'banh-mi', name: 'Bánh mì', emoji: '🥖', re: W('bánh mì|bánh mỳ|banh mi'), pl: W('banh mi|banh my'), cuisine: ['sandwich', 'banh_mi'] },
  { id: 'banh-cuon', name: 'Bánh cuốn', emoji: '🫓', re: W('bánh cuốn'), pl: W('banh cuon') },
  { id: 'banh-xeo', name: 'Bánh xèo / bánh khọt', emoji: '🥞', re: W('bánh xèo|bánh khọt'), pl: W('banh xeo|banh khot') },
  { id: 'banh-trang', name: 'Bánh tráng', emoji: '🫔', re: W('bánh tráng(?: trộn| nướng)?'), pl: W('banh trang') },
  { id: 'xoi', name: 'Xôi', emoji: '🍙', re: W('xôi'), pl: W('xoi xeo|xoi ga|xoi yen') },
  { id: 'nem', name: 'Nem / chả giò', emoji: '🌯', re: W('nem rán|nem nướng|nem lụi|chả giò|nem cua bể|gỏi cuốn|bò bía'), pl: W('nem nuong|cha gio|goi cuon') },
  { id: 'lau', name: 'Lẩu', emoji: '🫕', re: W('lẩu|hot ?pot|haidilao|manwah|kichi'), pl: W('hotpot|hot pot|lau de|lau ga|lau bo|lau thai|lau nam|lau hai san'), cuisine: ['hot_pot', 'hotpot', 'fondue'] },
  { id: 'nuong', name: 'Nướng / BBQ', emoji: '🔥', re: W('nướng|bbq|barbecue|grill|gogi|sumo'), pl: W('do nuong|nuong ngoi|bbq'), cuisine: ['barbecue', 'bbq', 'grill'], g: ['barbecue_restaurant'] },
  { id: 'oc', name: 'Ốc', emoji: '🐚', re: W('ốc'), pl: W('oc luoc|quan oc') },
  { id: 'hai-san', name: 'Hải sản', emoji: '🦐', re: W('hải sản|seafood|cua ghẹ|ghẹ|tôm hùm|hàu'), pl: W('hai san|seafood'), cuisine: ['seafood', 'fish'], g: ['seafood_restaurant'] },
  { id: 'de', name: 'Dê / bò tùng xẻo', emoji: '🐐', re: W('dê|tùng xẻo|bê thui'), pl: W('thit de|lau de|tung xeo') },
  { id: 'vit', name: 'Vịt / ngan', emoji: '🦆', re: W('vịt|ngan|ngỗng'), pl: W('vit quay') },
  { id: 'bo', name: 'Bò bít tết / bò né', emoji: '🥩', re: W('bít tết|bò né|beefsteak|steak|bò tơ'), pl: W('bit tet|bo ne|steak'), cuisine: ['steak_house', 'steak'], g: ['steak_house'] },
  { id: 'ga-ran', name: 'Gà rán', emoji: '🍗', re: W('gà rán|gà chiên|fried chicken|kfc|jollibee|texas chicken|popeyes|lotteria|gà nướng'), pl: W('ga ran|ga chien|kfc|jollibee|lotteria'), cuisine: ['chicken', 'fried_chicken'], g: ['chicken_restaurant'] },
  { id: 'pizza', name: 'Pizza', emoji: '🍕', re: W('pizza|pizza4p.s|4p.s'), pl: W('pizza'), cuisine: ['pizza'], g: ['pizza_restaurant'] },
  { id: 'burger', name: 'Burger', emoji: '🍔', re: W('burgers?|hamburgers?|mcdonald.?s|burger king'), pl: W('burgers?'), cuisine: ['burger'], g: ['hamburger_restaurant'] },
  { id: 'pasta', name: 'Mì Ý / món Âu', emoji: '🍝', re: W('mì ý|mỳ ý|pasta|spaghetti|bistro|trattoria'), pl: W('pasta|spaghetti|mi y'), cuisine: ['italian', 'french', 'european', 'western', 'pasta'], g: ['italian_restaurant', 'french_restaurant', 'mediterranean_restaurant'] },
  { id: 'sushi', name: 'Sushi / món Nhật', emoji: '🍣', re: W('sushi|sashimi|izakaya|udon|ramen|tokyo|nhật bản'), pl: W('sushi|sashimi|ramen|udon|izakaya'), cuisine: ['sushi', 'japanese', 'ramen'], g: ['sushi_restaurant', 'japanese_restaurant', 'ramen_restaurant'] },
  { id: 'han', name: 'Món Hàn', emoji: '🇰🇷', re: W('tokbokki|tteokbokki|kimbap|gimbap|kimchi|hàn quốc|korean|seoul'), pl: W('tokbokki|kimbap|kimchi|han quoc|korean'), cuisine: ['korean'], g: ['korean_restaurant'] },
  { id: 'trung', name: 'Món Trung / dimsum', emoji: '🥟', re: W('dim ?sum|há cảo|xíu mại|mì vịt tiềm|quảng đông|tứ xuyên|món hoa'), pl: W('dimsum|dim sum|ha cao|xiu mai'), cuisine: ['chinese', 'dim_sum', 'cantonese', 'sichuan'], g: ['chinese_restaurant'] },
  { id: 'thai', name: 'Món Thái', emoji: '🇹🇭', re: W('món thái|tom ?yum|thai food|thai express'), pl: W('mon thai|tom ?yum'), cuisine: ['thai'], g: ['thai_restaurant'] },
  { id: 'an-do', name: 'Món Ấn / Trung Đông', emoji: '🍛', re: W('ấn độ|indian|curry|cà ri|kebab|doner|halal'), pl: W('an do|indian|curry|kebab'), cuisine: ['indian', 'kebab', 'turkish', 'middle_eastern', 'arab'], g: ['indian_restaurant', 'middle_eastern_restaurant', 'turkish_restaurant'] },
  { id: 'chay', name: 'Đồ chay', emoji: '🥬', re: W('chay|vegan|vegetarian'), pl: W('an chay|com chay|vegan|vegetarian'), cuisine: ['vegetarian', 'vegan'], g: ['vegetarian_restaurant', 'vegan_restaurant'] },
  { id: 'an-vat', name: 'Ăn vặt', emoji: '🍢', re: W('ăn vặt|nem chua rán|xiên|xiên que|cá viên|khoai tây chiên|snack'), pl: W('an vat|nem chua ran|xien que') },
  { id: 'che', name: 'Chè', emoji: '🍧', re: W('chè'), pl: W('che thai|che khuc bach') },
  { id: 'kem', name: 'Kem', emoji: '🍦', re: W('kem|ice ?cream|gelato|baskin|swensen'), pl: W('ice ?cream|gelato'), cuisine: ['ice_cream', 'frozen_yogurt'], amenity: ['ice_cream'], g: ['ice_cream_shop'] },
  { id: 'tra-sua', drink: true, name: 'Trà sữa / trà', emoji: '🧋', re: W('trà sữa|milk ?tea|bubble tea|tocotoco|gong ?cha|koi|phê la|trà chanh|katinat'), pl: W('tra sua|milk ?tea|bubble tea|tra chanh|tocotoco'), cuisine: ['bubble_tea', 'tea'], g: ['tea_house'] },
  { id: 'banh-ngot', name: 'Bánh ngọt / tiệm bánh', emoji: '🍰', re: W('bánh ngọt|tiệm bánh|bakery|bakehouse|cake|patisserie|tous les jours|paris baguette|abc bakery'), pl: W('banh ngot|bakery|cake'), cuisine: ['cake', 'pastry', 'bakery'], shop: ['bakery', 'pastry', 'confectionery'], g: ['bakery', 'dessert_shop'] },
  { id: 'cafe', drink: true, name: 'Cà phê', emoji: '☕', re: W('cà phê|cafe|café|coffee|highlands|starbucks|cộng cà phê|trung nguyên'), pl: W('ca phe|cafe|coffee'), cuisine: ['coffee_shop', 'coffee'], amenity: ['cafe'], g: ['cafe', 'coffee_shop'] },
  { id: 'bia', drink: true, name: 'Bia / quán nhậu', emoji: '🍺', re: W('bia hơi|bia|beer|pub|nhậu|craft'), pl: W('bia hoi|beer|pub|nhau'), amenity: ['bar', 'pub', 'biergarten'], g: ['bar', 'pub'] },

  // Nhóm chung — chỉ dùng khi không khớp món cụ thể nào ở trên
  { id: 'bun-khac', name: 'Bún (khác)', emoji: '🍜', re: W('bún'), pl: W('bun'), generic: true },
  { id: 'mi-khac', name: 'Mì / mỳ (khác)', emoji: '🍜', re: W('mì|mỳ|noodles?'), pl: W('noodles?'), cuisine: ['noodle', 'noodles'], g: ['noodle_shop'], generic: true },
  { id: 'com', name: 'Cơm (bình dân, văn phòng…)', emoji: '🍚', re: W('cơm|cơm niêu|cơm văn phòng|cơm bình dân'), pl: W('com binh dan|com van phong'), cuisine: ['rice'], generic: true },
  { id: 'mon-viet', name: 'Món Việt (khác)', emoji: '🇻🇳', re: W('quán ăn|nhà hàng việt|món việt|đặc sản'), cuisine: ['vietnamese', 'asian', 'regional'], g: ['vietnamese_restaurant', 'asian_restaurant'], generic: true },
  { id: 'do-an-nhanh', name: 'Đồ ăn nhanh', emoji: '🍟', amenity: ['fast_food'], g: ['fast_food_restaurant', 'meal_takeaway', 'sandwich_shop'], generic: true },
  { id: 'nha-hang', name: 'Nhà hàng / quán ăn khác', emoji: '🍽️', amenity: ['restaurant', 'food_court'], g: ['restaurant', 'food_court', 'buffet_restaurant', 'brunch_restaurant'], generic: true, last: true },
];

export const DISH_BY_ID = Object.fromEntries(DISHES.map((d) => [d.id, d]));

function matchDish(d, p) {
  if (d.re && d.re.test(p.textLower)) return true;
  if (d.pl && d.pl.test(p.textPlain)) return true;
  if (d.cuisine && p.cuisine.some((c) => d.cuisine.includes(c))) return true;
  if (d.g && p.types.some((t) => d.g.includes(t))) return true;
  if (d.amenity && p.amenity && d.amenity.includes(p.amenity)) return true;
  if (d.shop && p.shop && d.shop.includes(p.shop)) return true;
  return false;
}

/** Trả về danh sách id món của một quán. */
export function classify(place) {
  const text = [place.name, place.altName, place.gTypeLabel].filter(Boolean).join(' · ');
  const p = {
    textLower: text.toLowerCase(),
    textPlain: plain(text),
    cuisine: place.cuisine || [],
    types: place.types || [],
    amenity: place.amenity,
    shop: place.shop,
  };
  // Google types chung chung (restaurant, food, cafe…) chỉ có ý nghĩa nếu không có gì cụ thể hơn
  const specific = DISHES.filter((d) => !d.generic && matchDish(d, p)).map((d) => d.id);
  if (specific.length) return specific;
  const gen = DISHES.filter((d) => d.generic && !d.last && matchDish(d, p)).map((d) => d.id);
  if (gen.length) return gen.slice(0, 1);
  return ['nha-hang'];
}

/** Chuyển truy vấn người dùng ("bún riêu") thành các id món khớp. */
export function dishesForQuery(q) {
  if (!q) return [];
  const lower = q.toLowerCase().trim();
  const pl = plain(lower);
  return DISHES.filter((d) => {
    const n = d.name.toLowerCase();
    return n.includes(lower) || plain(n).includes(pl) || (d.re && d.re.test(lower)) || (d.pl && d.pl.test(pl));
  }).map((d) => d.id);
}

// Món phổ biến dùng cho chế độ "quét thêm theo tên món" của Google
export const DEEP_SCAN_QUERIES = [
  'bún riêu', 'bún chả', 'phở', 'bún bò', 'bún đậu mắm tôm', 'cơm tấm', 'bánh mì', 'lẩu',
  'đồ nướng', 'ốc', 'hải sản', 'pizza', 'gà rán', 'trà sữa', 'quán ăn ngon',
];
