/**
 * Every language people in India speak (owner, 26 Dec 2026: "no language should be missed"): the 121 languages of the
 * Census of India 2011 and its large mother tongues (Bhojpuri, Marwari, Banjara…), and sign language. The names are kept as
 * they stand here, in English; the ten on top are also translated. One that is still missing can be typed.
 */
export const COMMON_LANGUAGES = ['Kannada', 'Hindi', 'English', 'Tamil', 'Telugu', 'Urdu', 'Malayalam', 'Marathi', 'Bengali', 'Odia'] as const;

/** "Name" or "Name|other name|other name": the other names are only searched. */
const REST = `
Adi|Adi Gallong|Galo;Ahirani|Khandeshi;Anal;Angami;Angika;Ao;Apatani;Arabic|Arbi;Assamese;Awadhi;Badaga;Baghati;Bagheli|Baghelkhandi;Bagri;Balti;Banjara|Lambadi|Lamani|Banjari;Barel;Baori;Beary|Byari;
Bhadrawahi;Bhilali;Bhili|Bhilodi;Bhojpuri;Bhotia;Bhumij;Bishnoi;Bishnupriya Manipuri|Bishnupuriya;Bodo|Boro;Braj Bhasha|Brajbhasha;Bundeli|Bundelkhandi;Chakhesang;Chakma;Chambeali;Chang;Chhattisgarhi;Chokri|Chakru;Churahi;
Dakhni|Deccani;Dangi;Deori;Dhundhari;Dhurwa|Parji;Dimasa;Dogri;Dorli;Gaddi|Bharmauri;Gadaba;Gamit|Gamti|Gavit;Gangte;Garasia;Garhwali;Garo;Gondi;Gujari|Gojri|Gurjari;Gujarati;Hajong|Haijong;Halabi|Halbi;Halam;Harauti|Hadoti;Haryanvi;Himachali;Hmar;Ho;
Indian Sign Language|Sign language|deaf;Jatapu;Jaunsari|Jaunpuri;Juang;Kabui|Rongmei;Kachari;Kachchhi|Kutchi;Kaikadi;Kangri;Karbi|Mikir;Karmali;Kashmiri;Kharia;Khasi;Khezha;Khiamniungan|Khiemnungan;Khortha|Khotta;Kinnauri;Kishtwari;Kisan;
Koch;Koda|Kora;Kodava|Kodagu|Coorgi;Kokborok|Tripuri|Kokbarak;Kokna|Kokni|Kukna;Kolami;Koli;Kom;Konda;Konkani;Konyak;Korku;Korwa;Koya;Kui|Khond|Kondh;Kuki;Kulvi|Kullu;Kumaoni|Kumauni;Kurmali|Kurmali Thar;Kurukh|Oraon;Kuvi;
Ladakhi;Lahauli;Lahnda|Multani|Bahawalpuri;Lepcha;Liangmei|Liangmai;Limbu;Lohara;Lotha;Magahi|Magadhi;Mahili|Mahali;Maithili;Malto;Malvani|Malwani;Malvi;Mandeali;Manipuri|Meitei;Mao|Paola;Mara|Lakher;Maram;Maria|Muria;Maring;Marwari;
Mawchi;Mewari;Mewati;Mishing|Miri;Mishmi;Mizo|Lushai;Mogh;Monpa;Munda;Mundari;Muwasi;Nagpuri|Nagpuria|Sadri|Sadan;Nepali|Gorkhali;Nicobarese;Nimadi;Nocte;Nyishi|Nissi|Dafla;Pahari;Paite;Panch Pargania;Pashto|Afghani|Kabuli;Pawari|Powari;Pawi;Persian|Farsi;Phom;Pochury;Punjabi;
Rabha;Rai;Rajasthani;Rathi;Reang|Bru;Rengma;Sangtam;Sanskrit;Santali;Saurashtra|Saurashtri;Savara|Saora;Sherpa;Shina;Simte;Sindhi;Siraji;Sumi|Sema;Surjapuri;Surgujia;Tadavi;Tamang;Tangkhul;Tangsa;Thado;Tharu;Tibetan;Tiwa|Lalung;Tulu;
Vaiphei;Wagdi;Wancho;Yimkhiung|Yimchungre;Zeliang;Zeme|Zemi;Zou`;

export interface SpokenLanguage {
  name: string;
  /** Other names, small letters. */
  also: string;
}

export const ALL_LANGUAGES: readonly SpokenLanguage[] = [
  ...COMMON_LANGUAGES.map((name) => ({ name, also: '' })),
  ...REST.split(';').map((entry) => {
    const [name = '', ...also] = entry.trim().split('|');
    return { name, also: also.join(', ').toLowerCase() };
  }),
].sort((a, b) => a.name.localeCompare(b.name));
