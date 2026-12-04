# Landing Pad: Teknik Doküman (White Paper)

Sürüm 0.1 · 22 Kasım 2026 · Test ağı aşaması

Landing Pad, her coinin bir taban fiyatına sahip olduğu bir meme coin çıkarma platformudur. Bu taban fiyat, kimsenin para çekemediği bir sözleşmede tutulan parayla karşılanır. Bu doküman platformun nasıl çalıştığını, neye karşı koruduğunu, neye karşı korumadığını ve bugün neyin hazır olduğunu anlatır.

## 1. Sorun

Meme coin çıkışlarının çoğu aynı şekilde biter. İlk alıcılar ve coini oluşturan kişi, neredeyse bedavaya gelmiş coinleri tutar ve bunları sonradan gelenlere satar. Klasik bir bağlanma eğrisinde havuzdaki para piyasa değerinin yalnızca küçük bir kısmıdır; bu yüzden satış başladığında fiyatın altında hiçbir şey yoktur. Alışılmış önlemler (kilitler, kademeli serbest bırakma, satış vergileri) ya birinin sözünü tutmasına ya da değiştirilebilen bir kurala dayanır.

Landing Pad, erken dönemin ucuz coinlerini kaldırır ve her coinin altına gerçek para koyar.

## 2. Bir coin nasıl çalışır

Landing Pad'de çıkarılan her coinin koşulları aynıdır. Oluşturan kişi yalnızca adı, sembolü, görseli, açıklamayı ve bağlantıları seçer.

| Koşul | Değer |
|---|---|
| Toplam arz | 1,000,000,000 coin, bir kez oluşturulur |
| Satış | İlk 800,000,000 coin tek bir sabit fiyattan |
| Satış fiyatı (dolar rezervi) | Coin başına $0.0001, yani $100,000 piyasa değeri |
| Tabanın üstü | Son 200,000,000 coin, yükselen bir eğriyle fiyatlanır |
| İşlem ücreti | Her alımdan ve her satımdan %1.25 |
| Cüzdan sınırı | Cüzdan başına arzın %2.5'i (25,000,000 coin) |
| Oluşturana verilen coin | Yok |

### 2.1 Herkese tek fiyat

İlk 800 milyon coin, oluşturan dahil herkese aynı fiyattan satılır. Ucuz bir erken tur yoktur; bu yüzden kimse sizinkinden daha ucuza gelmiş coin tutmaz.

### 2.2 Karşılığı olan taban

Piyasadan çıkan her coin, o coinin **taban rezervine** bir taban fiyatı yatırır. Bu yüzden rezervde, dolaşımdaki bütün coinleri taban fiyattan geri almaya yetecek para her zaman bulunur. Her sahip, coinlerini istediği zaman piyasaya geri satabilir ve %1.25 ücret düşüldükten sonra taban fiyatı alır.

Dolar rezerviyle örnek:

| Adım | Tutar |
|---|---|
| Ödediğiniz | $1,000.00 |
| Alım ücreti (%1.25) | $12.50 |
| Aldığınız coin | 9,875,000 |
| Hepsini taban fiyattan geri satarsınız | Ücretten önce $987.50 |
| Satım ücreti (%1.25) | $12.34 |
| Elinize geçen | $975.16 |

Taban fiyattan alıp sonra satmak toplam %2.48 ücrete mal olur. Taban fiyattan alan birinin mekanizmanın kendisi yüzünden kaybedebileceği en fazla tutar budur. 6. bölümdeki riskler ayrıdır.

### 2.3 Mezuniyet ve yükselen taban

Satıştaki 800 milyon coinin tamamı satıldığında coin **mezun** olmuş sayılır. Bundan sonra her işlemden rezervde kalan %0.45, rezervi gerekenden büyük hale getirir ve taban fiyat buna göre yükseltilir:

> taban fiyat = taban rezervi ÷ (dolaşımdaki coin sayısı ile 800,000,000'dan büyük olanı)

Taban fiyat hiçbir zaman düşürülmez. Mezuniyet anında $100,000 değerindeki bir coin için rezervde yaklaşık $80,365 bulunur; yani taban, satış fiyatının yaklaşık %0.46 üstünde başlar ve işlem hacmiyle birlikte yükselir.

### 2.4 Tabanın üstü

Son 200 milyon coin, taban fiyata ek olarak, bu coinler satıldıkça büyüyen bir prim karşılığında satılır. Prim ayrı bir **prim rezervinde** tutulur ve coinler aynı çizgi boyunca geri satıldığında iade edilir.

| Eğriden satılan coin | Sıradaki coinin fiyatı | Bu fiyattaki piyasa değeri |
|---|---|---|
| 0 | $0.0001 | $100,000 |
| 100,000,000 | yaklaşık $0.0004 | yaklaşık $400,000 |
| 150,000,000 | yaklaşık $0.0016 | yaklaşık $1,600,000 |
| 190,000,000 (eğrinin sonu) | yaklaşık $0.04 | yaklaşık $40,000,000 |

Taban yalnızca taban fiyatı karşılar. Tabanın üstünde prim ödeyen bir alıcı, başkaları ondan önce satarsa bu primi kaybedebilir.

### 2.5 %1.25 nereye gider

| Pay | Gittiği yer | Amaç |
|---|---|---|
| %0.30 | Coini oluşturan kişi | Yalnızca coin işlem gördüğünde ödenir |
| %0.45 | Coinin taban rezervi | Mezuniyetten sonra tabanı bütün sahipler için yükseltir |
| %0.50 | Platform cüzdanı | Platformun işletilmesi |

### 2.6 Cüzdan sınırı

Hiçbir cüzdan bir coinin arzının %2.5'inden fazlasını tutamaz. Bu, oluşturanın cüzdanı dahil bütün cüzdanlar için geçerlidir. Sınır, tek bir adresin bir seferde satabileceği miktarı kısıtlar. Bir kişinin birden çok cüzdan kullanmasını engelleyemez: bir blokzincir iki adresin aynı kişiye ait olduğunu bilemez.

### 2.7 Test ağlarında: üç plan

Plan 1, yukarıda anlatılan coindir. İki değişiklik yalnızca test ağlarında (Sepolia ve Solana devnet), değeri olmayan test parasıyla çalışır; herkes deneyip oy verebilsin diye. Hiçbiri gerçek bir ağda çalışmaz.

**Plan 2: isteğe bağlı koruma.** Satış bittikten sonraki bir alımdan önce alıcı, tutarın %0, %30, %50 veya %70'ini kendi adına ayırabilir. Bu kısım coin almaz ve fiyatı oynatmaz. Satışta, satılan coin oranında ücretsiz geri döner; her şeyini satmış bir cüzdan kalanını geri alabilir. Korumalı alımda cüzdan sınırı yoktur; diğer alımlarda %2,5 sınırı sürer. Koruma, en son satanın kaybını azaltır. Ortadan kaldırmaz.

**Plan 3: iki aşamalı eğri.** Birinci aşamada eğrinin ilk 100 milyon coini hızla yükselir, yaklaşık 100 milyon dolarlık piyasa değerine kadar. İkinci aşamada son 100 milyon coin, başlangıç derinliği yaklaşık 10 milyon dolar olan sabit çarpımlı bir havuz gibi işlem görür; böylece fiyat yavaş hareket eder ve eğriden 197 milyon coin satıldığında yaklaşık 112 milyar dolara ulaşır.

| Piyasa değeri | Satılan eğri coini | Yatırılan para, yaklaşık |
|---|---|---|
| 100 milyon $ | 100 milyon | 0,4 milyon $ |
| 1 milyar $ | 168 milyon | 22 milyon $ |
| 10 milyar $ | 190 milyon | 90 milyon $ |
| 100 milyar $ | 196,8 milyon | 307 milyon $ |

İkinci aşamada fiyatı %1 oynatmak 100 milyon dolarda yaklaşık 50.000 $, 1 milyar dolarda yaklaşık 160.000 $ alım gerektirir; satışlar da fiyatı aynı yavaşlıkla düşürür. 100 milyon doların altında eğri, plan 1'dekinden daha hızlı yükselir. Her planda, tabanın üstünde ödeyip başkalarından sonra satan alıcı, tabanın üstünde ödediğini kaybedebilir; taban yalnızca taban fiyatını karşılar.

## 3. Kim neyi kontrol eder

| Unsur | Parasını kim hareket ettirebilir veya onu kim değiştirebilir |
|---|---|
| Bir coinin rezervleri | Hiç kimse. Para yalnızca formüle göre satıcıya, %0.30 ücret olarak oluşturana veya %0.50 ücret olarak platform cüzdanına çıkar |
| Bir coin | Yalnızca sahipleri. Yeni basım yok, durdurma yok, kara liste yok, %2'nin üzerinde ücret yok |
| Platform cüzdanı | Platform ekibi. %0.50 ücreti alır |
| Fabrika sahibi | Platform cüzdanını değiştirebilir ve işlem ücretini ve paylaşımını belirleyebilir, toplamda asla %2'nin üzerinde değil, 90 güne kadar promosyonlar dahil. Başka hiçbir şey: durdurma yok, dondurma yok, rezervlere erişim yok. Güvenlik düzeltmeleri yeni sürüm olarak çıkar |

Coin ve piyasa sözleşmelerinin sahibi yoktur; yükseltme, durdurma ve para çekme işlevleri de yoktur. Oluşturanın çıkıştan sonra hiçbir özel yetkisi kalmaz. Testler, durumu değiştirebilen işlevlerin tam listesini sabitler; bu yüzden bir yönetici işlevi eklemek derlemeyi başarısız kılar.

Bu tasarımın bedeli: çıkıştan sonra bir hata bulunursa, kimse çalışan bir piyasayı durduramaz veya düzeltemez.

**Sandviç işlemlerine karşı kurallar.** Sandviç, bir botun bir trader'dan hemen önce alıp hemen sonra satması ve farkı cebine koymasıdır. En yeni test sürümleri bunun hızlı biçimini reddeder. EVM ağlarında bir cüzdan, bir coini satın aldığı blokta satamaz ve gönderemez (Sepolia'da fabrika `0x457E3C01DDD350600015CA1c8481631dFDffe4Ac`). Solana'da bir coin satılmadan veya gönderilmeden önce 10 slot, yaklaşık 4 saniye tutulmalıdır; Token-2022 transfer hook'u bunu cüzdanlar arasındaki her transferde kontrol eder. Solana devnet'te 718 işlemlik bir saldırı testi iki kuraldan hiçbirini bozamadı. Bekleme süresinin bitmesini bekleyen daha yavaş bir sandviç, geniş fiyat kaymasına izin veren bir trader'dan hâlâ kâr edebilir. Bunu tamamen ortadan kaldırmak toplu (batch) mutabakat gerektirir; PoEF'in yaptığı da budur (bölüm 7).

## 4. Oluşturanlar için

- Coin çıkarmak bir ağ işlemine mal olur. Listeleme ücreti yoktur.
- Oluşturan kişi coin almaz. Coini tutmak isterse herkes gibi satış fiyatından, aynı %2.5 sınırı içinde satın alır; korumalı alımlarla (plan 2) oluşturanın cüzdanı %5'te durur.
- Oluşturan kişi coinindeki her işlemin %0.30'ini kazanır; bu tutar coin işlem gördükçe cüzdanına otomatik olarak ödenir.
- Oluşturanın kendi cüzdanı için sözleşmelerin uyguladığı çıkış kuralları: çıkıştan sonraki 30 gün hiçbir şey satmaz; ardından satın aldığı coinlerin %3'ü her gün serbest kalır (63. günde %99, 64. günde hepsi); ve 64. günden önce başka bir cüzdana coin gönderemez. Kurallar tek bir cüzdanı bağlar. Başka cüzdanlardan alan bir oluşturanı durdurmazlar; her coin sayfasındaki ilk 100 alıcı raporu oluşturana bağlı cüzdanları gösterir.

## 5. Ağlar ve rezerv para birimleri

- **Ağlar.** Sözleşmeler herhangi bir EVM ağında çalışır: Ethereum, BNB Chain, Base, Arbitrum, Optimism, Polygon, Avalanche, Robinhood Chain ve diğerleri. Bir coin, çıkarıldığı ağda yaşar.
- **Rezerv para birimi.** Platformun her kurulumu, coinlerini tek bir token ile fiyatlar ve karşılar: dolar bazlı bir stablecoin (USDT veya USDC) ya da tokenleştirilmiş hisse gibi başka bir standart token. Tokenleştirilmiş hissede taban bir hisse adedidir; bu yüzden dolar değeri hisseyle birlikte hareket eder.
- **Ağın kendi para birimiyle ödeme.** Bir takas yönlendiricisinin bağlı olduğu yerlerde alıcılar ETH veya BNB ile ödeyebilir ve ödeme alabilir. Ödeme girişte ve çıkışta dönüştürülür; rezervde yalnızca rezerv tokeni tutulur.
- **Başka bir ağda alma.** USDC ile karşılanan bir platformda satıcı, coini kendi ağında satıp dolarları başka bir ağda alabilir. Transfer Circle'ın kendi USDC köprüsünden (CCTP) geçer ve platform arada hiçbir şey tutmaz. Circle kendi ücretini tutardan alır. Bu özellik USDT veya tokenleştirilmiş hisseyle karşılanan platformlarda, ayrıca Circle köprüsünün hizmet vermediği BNB Chain ve Robinhood Chain üzerinde kullanılamaz.

## 6. Riskler

Platformu değeri olan herhangi bir şeyle kullanmadan önce bu bölümü okuyun.

- **Denetlenmedi.** Sözleşmeler, rastgele işlem ve saldırı simülasyonları dahil kendi testlerinden geçti. Bağımsız bir güvenlik denetçisi tarafından incelenmedi. Bir hata para kaybına yol açabilir. Denetim firmalarının yöntemleri ve ücretsiz araçlarıyla (Slither, durumlu fuzzing, cargo-audit, OWASP ve Solana kontrol listeleri) yapay zekâ tarafından yapılan iç güvenlik incelemesi açık kritik, yüksek veya orta önemde sorun bulmadı; bu bir dış denetim değildir (SECURITY-REVIEW.md, 3 Aralık 2026).
- **Kurtarma yok.** Kimse çalışan bir piyasayı durduramaz veya onaramaz. Bu, rezervi insanlardan korur ve hatalara karşı güvenlik ağını ortadan kaldırır.
- **Ücretler.** Taban fiyattan alıp satmak toplamda %2.48'e mal olur.
- **Prim riski.** Taban, taban fiyatı korur. Tabanın üstünde ödenen para korunmaz.
- **Rezerv tokeni riski.** Bir stablecoin sabitini kaybedebilir ve onu çıkaran kurum bir adresi dondurabilir. Tokenleştirilmiş bir hisse kendi hissesini izler ve kimin tutabileceğini kısıtlayabilir. Sözleşmeler bunların hiçbirine karşı savunma yapamaz.
- **Takas riski.** Ağın kendi para birimiyle ödeme, yönlendiriciye ve onun likiditesine bağlıdır ve rezerv tokeniyle ödemekten pahalı olabilir.
- **Köprü riski.** Başka bir ağda ödenen bir satış, dolarların oraya ulaşması için Circle'ın köprüsüne bağlıdır. Circle yavaşlarsa veya durursa teslimat bekler. Sözleşmeler bunu hızlandıramaz ve satışı geri alamaz.
- **Bağlantılı cüzdanlar.** %2.5 sınırı adres başınadır.
- **Satış yerine düz transferle piyasaya gönderilen coinler** gönderen için kaybolur.
- **Taban bir mekanizmadır.** Sözleşmenin bir coin için rezerv tokeniyle ödeyeceği tutardır. Kâr vaadi değildir ve sigorta değildir.

## 7. PoEF: Ekonomik Adalet Kanıtı

PoEF, Landing Pad'in denetlenebilir piyasalar için araştırma protokolüdür. İki parçası vardır: mutabakat kuralları sözleşmenin içine yazılmış bir toplu (batch) piyasa ve mutabakatı yapılan her toplu işlem üzerinde herkesin çalıştırabileceği bir kontrol seti. Landing Pad coinleri henüz PoEF üzerinden işlem görmüyor; PoEF kendi test piyasalarında çalışıyor ve Landing Pad'e entegrasyonu geliştirme aşamasında.

**Her toplu işlem için tek fiyat.** Emirler sabit bir pencere boyunca toplanır (Sepolia test piyasasında beş dakika); paraları veya coinleri emanette tutulur. Pencere kapandığında herkes mutabakatı gönderebilir; sözleşme bunu emirlerden yeniden hesaplar ve farklı olan her şeyi reddeder. Toplu işlemdeki tüm emirler tek bir takas fiyatından, yani en çok coinin el değiştirdiği fiyattan gerçekleşir. Bu fiyatta bir taraf diğerinden fazlaysa, kısa taraf büyüklükle orantılı paylaştırılır. Bu yüzden önce gelmek daha iyi fiyat getirmez ve botun önüne geçebileceği bir emir yoktur. Piyasa sözleşmesinin sahibi, yükseltme yolu ve yönetici fonksiyonu yoktur; kural metninin hash'ini saklar, böylece uyguladığı kurallar yayımlananlarla karşılaştırılabilir.

**Sekiz motor.** Mutabakatı yapılan her toplu işlemi sekiz motor kontrol eder. Her biri neyi kontrol ettiğini ve neyi kapsamadığını söyler.

| Motor | Neyi kontrol eder |
|---|---|
| Fair Genesis | Sözleşme yayımlanan derlemedir, yayımlanan parametrelerle ve sahipsizdir, ve boş başlamıştır |
| Fair Inclusion | Sözleşmenin kabul ettiği her emir toplu işlemdedir ve hiçbiri pencere dışında gelmemiştir |
| Fair Execution | Fiyat ve her dolum, kabul edilen emirler için açık kuralların verdiği sonuçtur |
| Fair Exit | Her satıcıya yetecek kadar yoksa herkes aynı payı alır ve kimse limitinin altında satmaz |
| Solvency | Piyasanın elindekiler, talep edilmemiş emirlere olan tüm borcunu ve ücretleri karşılar |
| Anti-Extraction | Bir toplu işlemde önce gelmek hiçbir şey kazandırmaz: tek fiyat ve her geliş sırasında aynı dolumlar |
| Economic Integrity | Giren her birim, çıkan her birime eşittir, sonuncusuna kadar |
| Accountability | Süresi dolmaya bırakılan bir toplu işlem piyasanın kendi durumundan kanıtlanır ve operatörün teminatından ödenir |

Sepolia test piyasasında 8 numaralı toplu işlem yedi motordan geçti; Accountability uygulanmadı, çünkü mutabakatı yapılan bir toplu işlemde telafi edilecek bir şey yoktur. Fair Genesis ve Solvency, Landing Pad coin piyasalarında da çalışır: sabit arz, yayımlanan şablonların kopyası olan coin ve piyasa sözleşmeleri, piyasa dışındaki her coinin ondan alınmış olması ve yaratıcının %5 içinde kalması.

**Herkesin yeniden hesaplayabileceği kayıtlar.** Mutabakatı yapılan bir toplu işlem bir kayda dönüşür: emirler, fiyat, her dolum ve motor sonuçları, bağımsız bir yeniden hesaplamayla. Toplu işlem kesinleştiğinde kaydı, metninin SHA-256 hash'iyle saklanır ve hash listesi her altı saatte bir herkese açık kod deposunda yayımlanır. Bir ziyaretçinin tarayıcısı kaydı alıp hash'ini hesaplayabilir ve karşılaştırabilir; tek bir birimi değiştirmek kontrolü başarısız kılar.

**Nerede çalışıyor.**

- Ethereum Sepolia: toplu piyasa `0xC3fDE2dE316849cD1Acf5F07bbCC978f5589Cd8b`, kural hash'i `0x40dd5e91…2c4477`.
- Solana devnet: toplu işlem programı `FLRUDiWr8DfhZEz9cfpSdqzupFRpV8EquxRQZq6TKwxB`, piyasa `BKd5Fm52SezRKEPBeJVsRnDAXfx5VuNPW96uLhGRhaSt`; PoEF sayfasından Phantom ile işlem yapılır. Mutabakat kurallarının JavaScript kopyası, 400 test vakasının 400'ünde referans motorla aynı dolumları verir.
- Diğer piyasalar: herkes yayımlanan toplu piyasa derlemesini (`poef-market-0.2.json`: oluşturma kodu, ABI ve yapıcı) kendi tokenları ve ayarlarıyla Sepolia'da kurup `landingpad.fun/poef-api/v1/registrations` üzerinden kaydedebilir. Başka her kod reddedilir. Toplu işlemleri aynı şekilde okunur, yeniden hesaplanır ve kaydedilir. Kayıt bir onay değildir.
- Geliştiriciler için: salt okunur bir istemci olan `poef.js` ve `landingpad.fun/poef-api/v1/openapi.json` adresinde bir OpenAPI tanımı.

**Sınırlar.** PoEF sözleşmeye ulaşan emirleri kapsar. Ulaşmadan engellenen bir emir iz bırakmaz. Anti-Extraction tek bir toplu işlemden söz eder, birden çok toplu işleme yayılan stratejilerden değil. Sözleşmeler denetlenmemiştir ve hiçbir kayıt VERIFIED olarak işaretlenmez; bu durum bir denetim ve gerçek bir ağ gerektirir. Mutabakat kuralları sözleşmelerde herkese açıktır. Araştırma çalışması, simülasyon laboratuvarı ve servis kodu mülkiyete tabidir; yazılı izin olmadan kopyalanamaz veya yeniden kullanılamaz.

## 8. Durum

| Bölüm | Durum |
|---|---|
| EVM sözleşmeleri | Yazıldı ve test edildi (95 sözleşme testi) |
| Web uygulaması ve kurulum sayfası | Yazıldı ve test edildi (26 tarayıcı testi), yayında |
| Test kurulumu | Sepolia test ağında yayında, değeri olmayan test parasıyla |
| Bağımsız güvenlik denetimi | Yapılmadı |
| Gerçek ağlarda kurulum | Yapılmadı. Yakında, iç güvenlik incelemesinden sonra |
| Solana | Program ve sayfa yazıldı ve birlikte test edildi. Test parasıyla çalışan bir test ağı olan Solana devnet üzerinde yayında ve bir daha değiştirilemeyecek şekilde kuruldu. Gerçek ağda değil |
| Bir ağda satıp başka bir ağda almak (köprü) | Yazıldı ve Circle sözleşmelerinin yerine geçen test sözleşmeleriyle test edildi. Henüz Circle'ın canlı köprüsünde çalıştırılmadı |
| Sandviç işlemlerine karşı kurallar | Test ağlarında çalışıyor: Sepolia'da aynı blok kuralı, Solana devnet'te 10 slot bekleme |
| PoEF toplu piyasaları | Sepolia ve Solana devnet'te test tokenlarıyla çalışıyor. Sekiz motor, saklanan kayıtlar, yayımlanan hash'ler. Denetlenmedi |
| Landing Pad coinlerinin PoEF ile işlem görmesi | Geliştiriliyor |

Sepolia'daki test kurulumu:

- Platform fabrikası: `0xB9d7b3021fe6B6ba389aFbdB01533b5c08B79AD6` (plan 2), `0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19` (plan 3), `0x457E3C01DDD350600015CA1c8481631dFDffe4Ac` (en yeni, aynı blok kuralıyla)
- Solana devnet: `GA9iZ7pTKbZCb15WzjpmoBu45zGEPUxRWFJD3zAKSk5W` (plan 2), `DLADaheHNKzh8fnXX7893u8r6c3qAcByLqVEahbBJ4JZ` (plan 3), `9Ns5zaDEQDESF2r1ZkxGTxUkicviLHaQvToqnXQYzzww` (en yeni: 10 slot beklemeli Token-2022)
- Site: https://landingpad.fun/
- Kod: https://github.com/w8nwzbf9h5-svg/jisr-launchpad

## 9. Bildirim

Bu doküman bir yazılımı anlatır. Herhangi bir coinin teklifi değildir ve finansal tavsiye değildir. Landing Pad'de çıkarılan coinleri platform değil, onları oluşturanlar yaratır. Platformu kullanan herkes kendi kararlarından sorumludur.

Bu bir çeviridir. Esas alınan sürüm İngilizce olandır; bir fark varsa İngilizce metin geçerlidir.
