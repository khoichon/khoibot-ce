const TABLE_TEXT = `
ba 巴 bo 波 bi 比 bu 布 bai 白 bei 贝 bao 宝 ban 班 ben 本 bin 宾 bang 邦 beng 崩 bing 冰
pa 帕 po 坡 pi 皮 pu 普 pai 派 pei 佩 pao 泡 pan 潘 pen 喷 pin 品 pang 庞 peng 彭 ping 平
ma 马 mo 莫 me 么 mi 米 mu 姆 mai 麦 mei 梅 mao 毛 mou 谋 man 曼 men 门 min 敏 mang 芒 meng 孟 ming 明
fa 法 fo 佛 fu 夫 fei 菲 fou 否 fan 范 fen 芬 fang 方 feng 风
da 达 de 德 di 迪 du 杜 dai 戴 dao 道 dou 斗 duo 多 dan 丹 dun 顿 dang 当 deng 登 ding 丁 dong 东 dui 对
ta 塔 te 特 ti 替 tu 图 tai 泰 tao 陶 tou 头 tuo 托 tan 坦 tun 吞 tang 唐 teng 腾 ting 廷 tong 通
na 娜 ne 呢 ni 尼 nu 努 nai 奈 nei 内 nao 瑙 nuo 诺 nan 南 nen 嫩 nang 囊 neng 能 ning 宁 nong 农
la 拉 le 勒 li 利 lu 卢 lai 莱 lei 雷 lao 劳 lou 楼 luo 洛 lan 兰 lin 林 lun 伦 lang 朗 leng 冷 ling 灵 long 龙
ga 嘎 ge 格 gu 古 gai 盖 gei 给 gao 高 gou 狗 guo 果 gan 甘 gen 根 gun 滚 gang 刚 geng 耿 gong 贡
ka 卡 ke 克 ku 库 kai 凯 kao 考 kou 口 kuo 阔 kan 坎 ken 肯 kun 昆 kang 康 keng 坑 kong 孔
ha 哈 he 赫 hu 胡 hai 海 hei 黑 hao 豪 hou 侯 huo 霍 han 汉 hen 很 hun 魂 hang 杭 heng 亨 hong 洪
ji 吉 jia 贾 jie 杰 jiao 焦 jiu 久 jian 简 jin 金 jiang 江 jing 京
qi 奇 qia 恰 qie 切 qiao 乔 qiu 邱 qian 钱 qin 琴 qiang 强 qing 青
xi 西 xia 夏 xie 谢 xiao 肖 xiu 休 xian 先 xin 欣 xiang 香 xing 星
zha 扎 zhe 哲 zhi 知 zhu 朱 zhai 翟 zhao 赵 zhou 周 zhuo 卓 zhan 詹 zhen 珍 zhang 张 zheng 郑 zhong 钟
cha 查 che 彻 chi 池 chu 楚 chai 柴 chao 超 chou 丑 chuo 绰 chan 禅 chen 陈 chang 常 cheng 成 chong 崇
sha 沙 she 舍 shi 石 shu 舒 shai 晒 shao 绍 shou 寿 shuo 硕 shan 山 shen 申 shang 尚 sheng 盛
za 杂 ze 泽 zi 兹 zu 祖 zai 载 zei 贼 zao 早 zou 邹 zuo 佐 zan 赞 zen 怎 zun 尊 zang 臧 zeng 增 zong 宗
ca 擦 ce 策 ci 茨 cu 粗 cai 蔡 cao 曹 cou 凑 cuo 措 can 灿 cen 岑 cun 村 cang 苍 ceng 层 cong 丛
sa 萨 se 瑟 si 斯 su 苏 sai 赛 sao 扫 sou 搜 suo 索 san 三 sen 森 sun 孙 sang 桑 seng 僧 song 松
a 阿 e 厄 ai 艾 ao 奥 ou 欧 an 安 en 恩 ang 昂 er 尔
ya 亚 ye 耶 yi 伊 you 尤 yan 延 yin 因 yang 杨 ying 英 yao 姚 yong 勇 yue 约 yu 于
wa 瓦 wo 沃 wei 韦 wu 乌 wai 外 wan 万 wen 文 wang 旺 weng 翁
`;

const TABLE = {};
const words = TABLE_TEXT.split(/\s+/).filter(Boolean);
for (let index = 0; index + 1 < words.length; index += 2) {
    TABLE[words[index]] = words[index + 1];
}

const BASE = { AA: "a", AE: "a", AH: "a", AO: "uo", AW: "ao", AY: "ai", EH: "e", EY: "ei", IH: "i", IY: "i", OW: "uo", OY: "ai", UH: "u", UW: "u" };
const NASAL_N = { a: "an", e: "en", ei: "en", i: "in", u: "un", uo: "un" };
const NASAL_NG = { a: "ang", e: "eng", ei: "eng", i: "ing", u: "ong", uo: "ong" };
const INITIAL = {
    B: "b", P: "p", M: "m", F: "f", D: "d", T: "t", N: "n", L: "l", R: "l", G: "g", K: "k", HH: "h", JH: "j", CH: "ch",
    SH: "sh", S: "s", Z: "z", ZH: "zh", V: "f", TH: "s", DH: "d"
};
const DEFAULT_FINAL = { b: "u", p: "u", m: "u", f: "u", d: "e", t: "e", n: "e", l: "e", g: "e", k: "e", h: "e", j: "i", q: "i", x: "i", zh: "i", ch: "i", sh: "i", z: "i", c: "i", s: "i" };
const PLAIN = { a: "a", e: "e", ai: "ai", ei: "ei", ao: "ao", ou: "ou", an: "an", en: "en", ang: "ang", eng: "eng", er: "er" };
const NO_ONSET = { i: "yi", u: "wu", ia: "ya", ie: "ye", iao: "yao", iu: "you", ian: "yan", in: "yin", iang: "yang", ing: "ying", uo: "wo", ui: "wei", un: "wen", ong: "yong" };

function emit(key) {
    return TABLE[key] || "";
}

function bare(final) {
    return emit(NO_ONSET[final] || PLAIN[final] || "");
}

function adjust(phoneme, onset, final) {
    if (phoneme === "JH") {
        const table = { a: ["j", "ia"], e: ["j", "ie"], ei: ["j", "ie"], i: ["j", "i"], ai: ["j", "ia"], ao: ["j", "iao"], ou: ["j", "iu"], an: ["j", "ian"], en: ["j", "in"], in: ["j", "in"], ang: ["j", "iang"], eng: ["j", "ing"], ing: ["j", "ing"] };
        return table[final] || ["zh", final];
    }
    if (phoneme === "CH") {
        const table = { i: ["q", "i"], ei: ["q", "ie"], in: ["q", "in"], ing: ["q", "ing"] };
        return table[final] || ["ch", final];
    }
    if (phoneme === "SH") {
        const table = { i: ["x", "i"], ei: ["x", "ie"], in: ["x", "in"], ing: ["x", "ing"] };
        return table[final] || ["sh", final];
    }
    if (phoneme === "S" || phoneme === "TH") {
        const table = { i: ["x", "i"], ei: ["s", "ai"], in: ["x", "in"], ing: ["x", "ing"] };
        return table[final] || ["s", final];
    }
    if (phoneme === "ZH") {
        return final === "ei" ? ["zh", "e"] : [onset, final];
    }
    if (phoneme === "G" || phoneme === "K") {
        const table = { i: ["j", "i"], in: ["j", "in"], ing: ["j", "ing"] };
        return table[final] || [onset, final];
    }
    if (phoneme === "HH") {
        const table = { i: ["x", "i"], in: ["x", "in"], ing: ["x", "ing"] };
        return table[final] || [onset, final];
    }
    if (phoneme === "V") {
        const table = { a: "wa", e: "wei", ei: "wei", i: "wei", u: "wu", ai: "wai", an: "wan", en: "wen", ang: "wang", eng: "weng", uo: "wo" };
        const mapped = table[final];
        return mapped ? ["", mapped] : [onset, final];
    }
    if (final === "uo" && (onset === "b" || onset === "p" || onset === "m" || onset === "f")) {
        return [onset, "o"];
    }
    if (final === "e" && (onset === "b" || onset === "p" || onset === "f")) {
        return [onset, "ei"];
    }
    if (final === "ei" && (onset === "t" || onset === "k")) {
        return [onset, "ai"];
    }
    if (final === "ei" && onset === "d") {
        return [onset, "e"];
    }
    return [onset, final];
}

function syllable(phoneme, final) {
    const initial = INITIAL[phoneme];
    if (initial === undefined) {
        return bare(final);
    }
    const [onset, fin] = adjust(phoneme, initial, final);
    if (!onset) {
        return emit(fin) || bare(fin);
    }
    const direct = emit(onset + fin);
    if (direct) {
        return direct;
    }
    return emit(onset + (DEFAULT_FINAL[onset] || "e")) + bare(fin);
}

function alone(phoneme) {
    if (phoneme === "M") {
        return emit("mu");
    }
    if (phoneme === "CH") {
        return emit("qi");
    }
    if (phoneme === "N" || phoneme === "NG") {
        return emit("en");
    }
    const initial = INITIAL[phoneme];
    if (initial === undefined) {
        return "";
    }
    return emit(initial + (DEFAULT_FINAL[initial] || "e"));
}

const GLIDE_W = { AA: "wa", AE: "wa", AH: "wo", ER: "wo", AO: "wo", OW: "wo", EH: "wei", EY: "wei", IH: "wei", IY: "wei", UH: "wu", UW: "wu", AW: "wa", AY: "wai", OY: "wai" };
const GLIDE_Y = { AA: "ya", AE: "ya", AH: "ye", ER: "ya", EH: "ye", EY: "ye", IH: "yi", IY: "yi", AO: "you", OW: "you", UH: "you", UW: "you", AW: "yao", AY: "ya", OY: "yi" };

function render(phones, isVowel) {
    let out = "";
    let index = 0;
    const nucleus = at => {
        const item = phones[at];
        if (item.p === "ER") {
            return { final: "er", used: 1 };
        }
        let final = BASE[item.p] || "a";
        if (item.p === "AH" && item.s === 0) {
            final = "e";
        }
        const next = phones[at + 1];
        const after = phones[at + 2];
        let used = 1;
        if (next && !isVowel(after)) {
            if (next.p === "N" && NASAL_N[final]) {
                final = NASAL_N[final];
                used = 2;
            } else if (next.p === "NG" && NASAL_NG[final]) {
                final = NASAL_NG[final];
                used = 2;
            }
        }
        if (item.p === "EH" && used === 1) {
            final = "ei";
        }
        return { final, used };
    };
    while (index < phones.length) {
        const item = phones[index];
        const next = phones[index + 1];
        if (isVowel(item)) {
            const { final, used } = nucleus(index);
            out += final === "er" ? emit("er") : (emit(NO_ONSET[final] || final) || bare(final));
            index += used;
        } else if ((item.p === "W" || item.p === "Y") && next && isVowel(next)) {
            const table = item.p === "W" ? GLIDE_W : GLIDE_Y;
            const key = table[next.p] || (item.p === "W" ? "wu" : "yi");
            const after = phones[index + 2];
            const coda = next.p !== "ER" && after && !isVowel(phones[index + 3]) ? after.p : "";
            const joined = { wa: { N: "wan", NG: "wang" }, wei: { N: "wen", NG: "weng" }, ya: { N: "yan", NG: "yang" }, yi: { N: "yin", NG: "ying" } }[key];
            if (coda && joined && joined[coda]) {
                out += emit(joined[coda]);
                index += 3;
            } else {
                out += emit(key);
                index += 2;
            }
        } else if (next && isVowel(next)) {
            const { final, used } = nucleus(index + 1);
            out += next.p === "ER" ? syllable(item.p, "e") : syllable(item.p, final);
            index += 1 + used;
        } else if ((item.p === "L" || item.p === "R") && index > 0 && isVowel(phones[index - 1])) {
            out += emit("er");
            index += 1;
        } else {
            out += alone(item.p);
            index += 1;
        }
    }
    return out;
}

module.exports = { render, TABLE };
