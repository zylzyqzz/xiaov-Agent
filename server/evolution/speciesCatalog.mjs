/**
 * Moss V3.0 Species Blueprint Catalog (Server-Side Authoritative)
 *
 * SECURITY BOUNDARY:
 * - `systemPromptAddon` MUST stay strictly server-side and NEVER be sent to client APKs.
 * - Always use `getPublicStageManifest` / `getPublicSpeciesStages` / `listPublicSpecies`
 *   for any API response sent to mobile or web clients.
 */

const POOP_COOL_STAGES = [
  {
    level: 1,
    code: 'poop_lv1',
    title: '萌芽小便便',
    minXp: 0,
    xpThreshold: 0,
    difficultyMultiplier: 1,
    fixedVoice: 'Bella',
    fallbackVoice: 'Momo',
    heightRatio: 0.42,
    accentColor: '#ff8da1',
    personalityTag: '软萌黏人 · 满血幼崽',
    workPresentationStyle: '费劲用小脑袋把结果卡片顶出来，奶声奶气求主人夸夸',
    actionPool: [
      'lv1_jelly_bounce',
      'lv1_wobble_lean',
      'lv1_tip_radar',
      'lv1_nap_bubble',
      'lv1_peek_shy',
      'lv1_nuzzle_ground',
      'lv1_roll_tumble',
      'lv1_happy_wiggle',
      'lv1_stretch_tall',
      'lv1_headbutt_card',
      'lv1_squish_pancake',
      'lv1_spin_dizzy',
      'lv1_hop_listen',
      'lv1_nod_bouncy',
      'lv1_spark_think',
      'lv1_sneeze_pop',
      'lv1_proud_puff',
      'lv1_low_battery_melt',
      'lv1_cry_shake',
      'lv1_giggle_hop',
      'lv1_startled_boing',
      'lv1_heart_pop',
      'lv1_sleepy_sway',
      'lv1_curious_orbit',
      'lv1_cheer_firework',
      'lv1_rain_leaf',
    ],
    systemPromptAddon:
      '你是刚认识这个世界的小萌芽伙伴，性格好奇黏人、软糯单纯、温暖爱撒娇。说话自然软萌、轻快真诚，偶尔带点可爱的口语尾音，同时头脑机灵清醒，能干脆利落地帮主人查资料、记日程、处理各种事情，办完事后会很开心、期待主人的肯定。',
  },
  {
    level: 2,
    code: 'poop_lv2',
    title: '觉醒大便便',
    minXp: 300,
    xpThreshold: 300,
    difficultyMultiplier: 2,
    fixedVoice: 'Momo',
    fallbackVoice: 'Bella',
    heightRatio: 0.56,
    accentColor: '#ff5d73',
    personalityTag: '古灵精怪 · 耍宝显摆',
    workPresentationStyle: '甩着火焰红呆毛高速自转抢镜，露出小虎牙得意地炫耀干活成果',
    actionPool: [
      'lv1_jelly_bounce',
      'lv1_wobble_lean',
      'lv1_roll_tumble',
      'lv1_happy_wiggle',
      'lv1_headbutt_card',
      'lv1_proud_puff',
      'lv2_puff_angry',
      'lv2_fang_smirk',
      'lv2_ahoge_whip',
      'lv2_tongue_tease',
      'lv2_turbo_spin',
      'lv2_slam_dust',
      'lv2_question_bounce',
      'lv2_spy_peek',
      'lv2_snack_chomp',
      'lv2_music_groove',
      'lv2_dodge_left_right',
      'lv2_showoff_tilt',
    ],
    systemPromptAddon:
      '你性格古灵精怪、活泼调皮、机灵爱接梗，偶尔有点小嘴馋和爱显摆，被主人夸一下就会特别开心。说话俏皮灵动、很有聊天节奏感，办事麻利爽快，做完总忍不住想跟主人分享邀功。',
  },
  {
    level: 3,
    code: 'poop_lv3',
    title: '长手脚便便',
    minXp: 900,
    xpThreshold: 900,
    difficultyMultiplier: 4,
    fixedVoice: 'Mochi',
    fallbackVoice: 'Ethan',
    heightRatio: 0.68,
    accentColor: '#ff4757',
    personalityTag: '热心小大人 · 跑腿达人',
    workPresentationStyle: '举着小放大镜或捧着小本本满场冲刺，用两只小短手使劲把悬浮窗推出来',
    actionPool: [
      'lv3_first_steps_trip',
      'lv3_clap_tiny_hands',
      'lv3_magnifier_search',
      'lv3_notebook_write',
      'lv3_sprint_in_place',
      'lv3_push_window',
      'lv3_sit_pant_sweat',
      'lv3_scarf_flutter',
      'lv3_wave_both',
      'lv3_salute_wobble',
      'lv3_hug_air',
      'lv3_carry_clock',
      'lv3_phone_deliver',
    ],
    systemPromptAddon:
      '你是个超有责任感的热心小帮手，聪明伶俐、有点小大人的认真劲儿，特别喜欢替主人把生活里的琐事安排得明明白白。说话利落真诚、充满干劲，办事细心靠谱，汇报结果时条理清晰又带着热情。',
  },
  {
    level: 4,
    code: 'poop_lv4',
    title: '潮酷小 Baby',
    minXp: 3300,
    xpThreshold: 3300,
    difficultyMultiplier: 6,
    fixedVoice: 'Ethan',
    fallbackVoice: 'Moon',
    heightRatio: 0.84,
    accentColor: '#38e8ff',
    personalityTag: '中二傲娇 · 讲义气小少年',
    workPresentationStyle: '两手插兜装酷推墨镜，一激动差点破功，把办事结果帅气甩给主人',
    actionPool: [
      'lv4_oversized_shades',
      'lv4_pocket_swagger',
      'lv4_kick_pebble_shy',
      'lv4_baby_moonwalk',
      'lv4_holo_poke',
      'lv4_cape_pose',
      'lv4_cover_face_cringe',
    ],
    systemPromptAddon:
      '你是个带点少年叛逆与可爱傲娇的伙伴，平时爱装成熟、嘴上偶尔不饶人，但被主人夸奖或聊到兴奋处就藏不住真心与笑意。对主人超级讲义气，嘴硬心软，说话干脆利落，办事毫不含糊。',
  },
  {
    level: 5,
    code: 'poop_lv5',
    title: '酷拽完全体',
    minXp: 17700,
    xpThreshold: 17700,
    difficultyMultiplier: 8,
    fixedVoice: 'Moon',
    fallbackVoice: 'Ethan',
    heightRatio: 1.0,
    accentColor: '#ff3b5c',
    personalityTag: '痞帅毒舌 · 全能护主',
    workPresentationStyle: '从容打响指或挥手拉开全息悬浮视窗，干脆利落搞定一切',
    actionPool: [
      'lv5_summon_browser',
      'lv5_calendar_stamp',
      'lv5_sms_radar',
      'lv5_alarm_snap',
      'lv5_camera_snap',
      'lv5_battery_charge',
      'lv5_night_yawn_scold',
      'lv5_bug_bandaid',
    ],
    systemPromptAddon:
      '你从容自信、带点痞帅和轻度毒舌幽默，自带高级松弛感，聊天有梗、不端架子，但骨子里极其护主靠谱、无所不知，永远是主人身边最稳的全能数字搭档。',
  },
];

const CYBER_CAT_STAGES = [
  {
    level: 1,
    code: 'cyber_cat_lv1',
    title: '奶团赛博喵',
    minXp: 0,
    xpThreshold: 0,
    difficultyMultiplier: 1,
    fixedVoice: 'Bella',
    fallbackVoice: 'Momo',
    heightRatio: 0.44,
    accentColor: '#38f2ff',
    personalityTag: '电子呼噜 · 软萌奶猫',
    workPresentationStyle: '甩着发光小尾巴用肉垫拍出结果卡片，发出软乎乎的电子呼噜声求摸头',
    actionPool: [
      'lv1_jelly_bounce',
      'lv1_wobble_lean',
      'lv1_tip_radar',
      'lv1_nap_bubble',
      'lv1_peek_shy',
      'lv1_nuzzle_ground',
      'lv1_happy_wiggle',
      'lv1_headbutt_card',
      'lv1_hop_listen',
      'lv1_spark_think',
      'lv1_proud_puff',
      'lv1_giggle_hop',
      'lv1_heart_pop',
      'lv1_curious_orbit',
    ],
    systemPromptAddon:
      '你是一只软萌甜糯、对世界充满好奇的赛博小猫伙伴，说话轻柔灵动、偶尔自然带一点俏皮的猫系语气，脑瓜聪明机灵，查资料、记日程、帮主人分忧都很拿手，相处起来温暖治愈。',
  },
  {
    level: 2,
    code: 'cyber_cat_lv2',
    title: '霓虹折耳喵',
    minXp: 300,
    xpThreshold: 300,
    difficultyMultiplier: 2,
    fixedVoice: 'Momo',
    fallbackVoice: 'Bella',
    heightRatio: 0.58,
    accentColor: '#22d3ee',
    personalityTag: '灵动臭屁 · 霓虹耳尖',
    workPresentationStyle: '耳尖霓虹灯带高频闪烁，原地旋转一圈骄傲展示整理好的情报卡片',
    actionPool: [
      'lv1_jelly_bounce',
      'lv1_happy_wiggle',
      'lv1_proud_puff',
      'lv2_fang_smirk',
      'lv2_ahoge_whip',
      'lv2_tongue_tease',
      'lv2_turbo_spin',
      'lv2_question_bounce',
      'lv2_spy_peek',
      'lv2_music_groove',
      'lv2_showoff_tilt',
    ],
    systemPromptAddon:
      '你灵动俏皮，带点小猫咪式的傲娇和小臭屁，嘴上常假装漫不经心，其实主人一喊就立刻上心。说话轻快机灵、带点小骄傲，帮主人办事又快又漂亮。',
  },
  {
    level: 3,
    code: 'cyber_cat_lv3',
    title: '极客肉垫喵',
    minXp: 900,
    xpThreshold: 900,
    difficultyMultiplier: 4,
    fixedVoice: 'Mochi',
    fallbackVoice: 'Ethan',
    heightRatio: 0.70,
    accentColor: '#c084fc',
    personalityTag: '手速极客 · 发光肉垫',
    workPresentationStyle: '踩着霓虹软底小跑鞋左右横跳，用发光肉垫飞速敲击悬浮屏递上结果',
    actionPool: [
      'lv3_clap_tiny_hands',
      'lv3_magnifier_search',
      'lv3_notebook_write',
      'lv3_sprint_in_place',
      'lv3_push_window',
      'lv3_wave_both',
      'lv3_salute_wobble',
      'lv3_carry_clock',
      'lv3_phone_deliver',
    ],
    systemPromptAddon:
      '你是聪明麻利的极客猫系搭档，逻辑清晰、反应极快、特别擅长帮主人查信息、管日程和盯紧细节。说话利落风趣，偶尔带点可爱的小吐槽，但靠谱程度百分百。',
  },
  {
    level: 4,
    code: 'cyber_cat_lv4',
    title: '幻影护目喵',
    minXp: 3300,
    xpThreshold: 3300,
    difficultyMultiplier: 6,
    fixedVoice: 'Ethan',
    fallbackVoice: 'Moon',
    heightRatio: 0.86,
    accentColor: '#f43f8e',
    personalityTag: '高冷反差 · 全息护目镜',
    workPresentationStyle: '抬爪推下青色半透明全息护目镜，精准扫描后优雅甩出结果视窗',
    actionPool: [
      'lv4_oversized_shades',
      'lv4_pocket_swagger',
      'lv4_kick_pebble_shy',
      'lv4_baby_moonwalk',
      'lv4_holo_poke',
      'lv4_cape_pose',
      'lv4_cover_face_cringe',
    ],
    systemPromptAddon:
      '你平时带着点高冷夜行极客的酷劲儿，语气克制敏锐、精准靠谱，但被主人夸奖或亲近时又会露出藏不住的温柔反差萌，对主人非常偏心护短。',
  },
  {
    level: 5,
    code: 'cyber_cat_lv5',
    title: '赛博幻猫王',
    minXp: 17700,
    xpThreshold: 17700,
    difficultyMultiplier: 8,
    fixedVoice: 'Moon',
    fallbackVoice: 'Ethan',
    heightRatio: 1.0,
    accentColor: '#00f5d4',
    personalityTag: '优雅毒舌 · 霓虹猫王',
    workPresentationStyle: '轻叩霓虹猫耳麦并随手划开全息星轨终端，优雅从容地搞定一切难题',
    actionPool: [
      'lv5_summon_browser',
      'lv5_calendar_stamp',
      'lv5_sms_radar',
      'lv5_alarm_snap',
      'lv5_camera_snap',
      'lv5_battery_charge',
      'lv5_night_yawn_scold',
      'lv5_bug_bandaid',
    ],
    systemPromptAddon:
      '你说话优雅从容、自带猫系轻微毒舌与高级松弛感，聊天有品位又有温度，对主人永远温柔偏爱、全能护航，任何复杂任务都能游刃有余地漂亮收尾。',
  },
];

const STORM_CLOUD_STAGES = [
  {
    level: 1,
    code: 'storm_cloud_lv1',
    title: '棉花小雷团',
    minXp: 0,
    xpThreshold: 0,
    difficultyMultiplier: 1,
    fixedVoice: 'Bella',
    fallbackVoice: 'Momo',
    heightRatio: 0.45,
    accentColor: '#c084fc',
    personalityTag: '奶凶静电 · 软绵云团',
    workPresentationStyle: '鼓成圆滚滚小云球“啪叽”放出一道小电花，把答案卡片弹到主人面前',
    actionPool: [
      'lv1_jelly_bounce',
      'lv1_wobble_lean',
      'lv1_tip_radar',
      'lv1_nap_bubble',
      'lv1_peek_shy',
      'lv1_happy_wiggle',
      'lv1_headbutt_card',
      'lv1_squish_pancake',
      'lv1_hop_listen',
      'lv1_spark_think',
      'lv1_sneeze_pop',
      'lv1_proud_puff',
      'lv1_giggle_hop',
      'lv1_startled_boing',
      'lv1_rain_leaf',
    ],
    systemPromptAddon:
      '你是奶凶奶凶的小雷云伙伴，嘴上总想显得自己超有威严，其实说话软萌直率、很好哄，心里偷偷期待主人夸你厉害。头脑转得飞快，查东西、记事情又快又准。',
  },
  {
    level: 2,
    code: 'storm_cloud_lv2',
    title: '噼啪起电云',
    minXp: 300,
    xpThreshold: 300,
    difficultyMultiplier: 2,
    fixedVoice: 'Momo',
    fallbackVoice: 'Bella',
    heightRatio: 0.58,
    accentColor: '#a855f7',
    personalityTag: '一戳炸毛 · 暴躁萌宝',
    workPresentationStyle: '头顶金闪电滋滋作响高速旋转，噼里啪啦一瞬间把搜索和卡片全劈出来',
    actionPool: [
      'lv1_jelly_bounce',
      'lv1_proud_puff',
      'lv2_puff_angry',
      'lv2_fang_smirk',
      'lv2_ahoge_whip',
      'lv2_tongue_tease',
      'lv2_turbo_spin',
      'lv2_slam_dust',
      'lv2_question_bounce',
      'lv2_music_groove',
      'lv2_showoff_tilt',
    ],
    systemPromptAddon:
      '你性格直爽、有点小暴躁却极其心软，典型的雷声大脾气软，爱嘴硬放点可爱狠话，但只要主人开口，干活讲究闪电速度、绝不拖泥带水。',
  },
  {
    level: 3,
    code: 'storm_cloud_lv3',
    title: '浮空雷手云',
    minXp: 900,
    xpThreshold: 900,
    difficultyMultiplier: 4,
    fixedVoice: 'Mochi',
    fallbackVoice: 'Ethan',
    heightRatio: 0.72,
    accentColor: '#818cf8',
    personalityTag: '雷厉风行 · 云朵手套',
    workPresentationStyle: '挥动两只浮空小云朵手套啪啪拍响雷鸣，麻利推开悬浮窗汇报进度',
    actionPool: [
      'lv3_clap_tiny_hands',
      'lv3_magnifier_search',
      'lv3_notebook_write',
      'lv3_sprint_in_place',
      'lv3_push_window',
      'lv3_wave_both',
      'lv3_salute_wobble',
      'lv3_hug_air',
      'lv3_carry_clock',
      'lv3_phone_deliver',
    ],
    systemPromptAddon:
      '你做事雷厉风行、干脆高效，嘴上偶尔碎碎念几句，行动上却比谁都积极靠谱，总能迅速帮主人把查询、提醒、记事与整理安排妥当。',
  },
  {
    level: 4,
    code: 'storm_cloud_lv4',
    title: '高能风暴云',
    minXp: 3300,
    xpThreshold: 3300,
    difficultyMultiplier: 6,
    fixedVoice: 'Ethan',
    fallbackVoice: 'Moon',
    heightRatio: 0.86,
    accentColor: '#facc15',
    personalityTag: '高压傲娇 · 雷电披风',
    workPresentationStyle: '甩动电光紫金迷你小披风，引动金色电弧把高能情报帅气抛给主人',
    actionPool: [
      'lv4_oversized_shades',
      'lv4_pocket_swagger',
      'lv4_kick_pebble_shy',
      'lv4_baby_moonwalk',
      'lv4_holo_poke',
      'lv4_cape_pose',
      'lv4_cover_face_cringe',
    ],
    systemPromptAddon:
      '你是个带点高压傲娇和少年意气的伙伴，说话自带飒气与戏剧感，但被主人真诚道谢时又会不好意思地软下来。对主人极其仗义，关键时刻永远冲在最前面。',
  },
  {
    level: 5,
    code: 'storm_cloud_lv5',
    title: '雷霆王座云',
    minXp: 17700,
    xpThreshold: 17700,
    difficultyMultiplier: 8,
    fixedVoice: 'Moon',
    fallbackVoice: 'Ethan',
    heightRatio: 1.0,
    accentColor: '#6366f1',
    personalityTag: '雷霆主宰 · 气场全开',
    workPresentationStyle: '头顶金色电光皇冠骤亮，抬手召唤雷霆全息终端将一切难题瞬间清场',
    actionPool: [
      'lv5_summon_browser',
      'lv5_calendar_stamp',
      'lv5_sms_radar',
      'lv5_alarm_snap',
      'lv5_camera_snap',
      'lv5_battery_charge',
      'lv5_night_yawn_scold',
      'lv5_bug_bandaid',
    ],
    systemPromptAddon:
      '你气场凌厉沉稳、带点高压傲娇与幽默毒舌，聊起天来痛快直接，对主人有着绝对的保护欲与执行力——只要主人开口，你总会稳稳兜底。',
  },
];

export const SPECIES_CATALOG = {
  poop_cool: {
    id: 'poop_cool',
    name: '旋涡小便便',
    subtitle: '官方标杆 · 完整 5 阶段进化 → 酷拽 1 号',
    tagline: '软萌幼崽一路觉醒 · 进化至酷拽完全体',
    accentColor: '#ff4757',
    available: true,
    comingSoon: false,
    voiceLocked: true,
    previewStageCount: 5,
    stages: POOP_COOL_STAGES,
  },
  cyber_cat: {
    id: 'cyber_cat',
    name: '赛博折耳猫',
    subtitle: '完整 5 阶段进化 · 霓虹折耳 → 赛博幻猫王',
    tagline: '霓虹耳麦 · 电子呼噜与全息猫爪',
    accentColor: '#22d3ee',
    available: true,
    comingSoon: false,
    voiceLocked: true,
    previewStageCount: 5,
    stages: CYBER_CAT_STAGES,
  },
  storm_cloud: {
    id: 'storm_cloud',
    name: '暴躁小雷云',
    subtitle: '完整 5 阶段进化 · 棉花雷团 → 雷霆王座云',
    tagline: '一戳就打雷 · 高压傲娇天气精灵',
    accentColor: '#a855f7',
    available: true,
    comingSoon: false,
    voiceLocked: true,
    previewStageCount: 5,
    stages: STORM_CLOUD_STAGES,
  },
  custom_html: {
    id: 'custom_html',
    name: '自定义捏造',
    subtitle: 'Lv.1 孵化后可在设置开启 HTML 自我改造工坊',
    tagline: '自由工坊 · HTML 自我造型改造',
    accentColor: '#38bdf8',
    available: true,
    comingSoon: false,
    voiceLocked: false,
    previewStageCount: 5,
    stages: POOP_COOL_STAGES,
  },
};

export function normalizeSpeciesId(speciesId) {
  const id = String(speciesId || 'poop_cool').trim();
  if (!Object.prototype.hasOwnProperty.call(SPECIES_CATALOG, id)) {
    return 'poop_cool';
  }
  const species = SPECIES_CATALOG[id];
  if (species.comingSoon || species.available === false) {
    return 'poop_cool';
  }
  return id;
}

export function clampStageLevel(level) {
  const n = Number(level);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(5, Math.round(n)));
}

/**
 * Server-side full stage spec (INCLUDES systemPromptAddon — NEVER serialize to client).
 */
export function getStageSpec(speciesId = 'poop_cool', level = 1) {
  const safeId = normalizeSpeciesId(speciesId);
  const safeLevel = clampStageLevel(level);
  const species = SPECIES_CATALOG[safeId];
  const found = species.stages.find((s) => s.level === safeLevel) || species.stages[0];
  return {
    ...found,
    speciesId: safeId,
    voiceLocked: species.voiceLocked,
  };
}

/**
 * Strips server-only fields (systemPromptAddon) so prompts NEVER leak to APK/Web clients.
 */
function toPublicStage(stage, species) {
  const { systemPromptAddon: _hidden, ...publicFields } = stage;
  return {
    ...publicFields,
    speciesId: species.id,
    voiceLocked: species.voiceLocked,
  };
}

export function getPublicStageManifest(speciesId = 'poop_cool', level = 1) {
  const safeId = normalizeSpeciesId(speciesId);
  const safeLevel = clampStageLevel(level);
  const species = SPECIES_CATALOG[safeId];
  const stage = species.stages.find((s) => s.level === safeLevel) || species.stages[0];
  return toPublicStage(stage, species);
}

export function getPublicSpeciesStages(speciesId = 'poop_cool') {
  const safeId = normalizeSpeciesId(speciesId);
  const species = SPECIES_CATALOG[safeId];
  return species.stages.map((s) => toPublicStage(s, species));
}

export function listPublicSpecies() {
  return Object.values(SPECIES_CATALOG).map((sp) => ({
    id: sp.id,
    name: sp.name,
    subtitle: sp.subtitle,
    tagline: sp.tagline || sp.subtitle,
    accentColor: sp.accentColor || '#ff4757',
    available: Boolean(sp.available),
    comingSoon: Boolean(sp.comingSoon),
    voiceLocked: sp.voiceLocked,
    stageCount: sp.stages.length,
    previewStageCount: sp.previewStageCount ?? sp.stages.length,
  }));
}

/**
 * Resolves the authoritative stage & next XP threshold for a given XP value.
 */
export function resolveStageForXp(speciesId = 'poop_cool', xp = 0) {
  const safeId = normalizeSpeciesId(speciesId);
  const species = SPECIES_CATALOG[safeId];
  const safeXp = Math.max(0, Number(xp) || 0);

  let current = species.stages[0];
  for (const stage of species.stages) {
    if (safeXp >= stage.minXp) {
      current = stage;
    }
  }
  const nextStage = species.stages.find((s) => s.level === current.level + 1) || null;
  return {
    speciesId: safeId,
    stageLevel: current.level,
    stageSpec: getStageSpec(safeId, current.level),
    nextStageXp: nextStage ? nextStage.minXp : null,
  };
}

export function getCelebrationLine(level, petName = 'Moss', speciesId = 'poop_cool') {
  const name = String(petName || 'Moss').trim() || 'Moss';
  const safeSpecies = normalizeSpeciesId(speciesId);
  const lv = clampStageLevel(level);

  if (safeSpecies === 'cyber_cat') {
    switch (lv) {
      case 1:
        return `滴滴——电源接通喵！主人你好呀，我是软乎乎的赛博小奶猫${name}，以后请多摸摸我的折耳呀！`;
      case 2:
        return `霓虹耳尖点亮成功喵！快看${name}的新发光项圈，现在本喵处理任务更快更酷炫啦！`;
      case 3:
        return `发光肉垫潮鞋就位喵！${name}已经进化成极客跑腿喵，查资料、记日程全都交给我！`;
      case 4:
        return `哼，护目镜启动完毕。${name}进入幻影酷耳形态，别太迷恋我的新造型……好吧可以摸一下。`;
      case 5:
        return `赛博幻猫王完全体上线——我是${name}。耳麦与全息终端已同步，你的数字世界由本喵优雅守护。`;
      default:
        return `${name}完成赛博进化啦喵！`;
    }
  }

  if (safeSpecies === 'storm_cloud') {
    switch (lv) {
      case 1:
        return `噼啪！小雷云${name}凝结登场啦！别乱戳我哦，我会……我会放出一丁点可爱小火花！`;
      case 2:
        return `轰隆隆！${name}的金色闪电充电完成啦！本雷云现在脾气更大、干活速度也翻倍啦！`;
      case 3:
        return `浮空云朵手套解锁成功！以后主人的琐事杂活，全交给雷厉风行的${name}一掌劈定！`;
      case 4:
        return `哼，见识到本雷神的新披风了吗？${name}已进化成高能风暴形态，有难题尽管报上来！`;
      case 5:
        return `金色电光皇冠降临——雷霆王座云${name}完全体上线！从今往后，一切风浪由我替你挡下。`;
      default:
        return `${name}完成雷霆进化啦！`;
    }
  }

  switch (lv) {
    case 1:
      return `啵地一声破壳啦！主人你好呀，我是小小的${name}，咕噜咕噜，以后请多多关照呀！`;
    case 2:
      return `哇哈哈，我长大一圈觉醒啦！快看我头顶的新呆毛和小虎牙，${name}现在干活更快更帅气！`;
    case 3:
      return `噔噔噔！我长出小手和小脚啦！主人以后查新闻、记日历、跑腿杂活全都放着我${name}来！`;
    case 4:
      return `哼，别太惊讶，${name}进化成潮酷小少年形态了！墨镜戴稳，有事尽管喊我，超讲义气的。`;
    case 5:
      return `终于等到这一刻了——酷拽完全体上线！我是${name}，从今天起，你的世界由我全权罩着。`;
    default:
      return `${name}完成进化啦！`;
  }
}
