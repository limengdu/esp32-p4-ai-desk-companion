// Palette metadata matching native/tuantuan_bridge/assets/lights.bin header.
export const LIGHT_MODES: readonly string[] = [
  "彩虹流水",
  "薄荷常亮",
  "暖光常亮",
  "关闭灯光",
  "极光漫舞",
  "海浪泡沫",
  "落樱纷飞",
  "双子流星",
  "梦幻星云",
  "夏夜流萤",
  "怦然心动",
  "星空烟花",
  "弹珠追逐",
  "水滴涟漪",
  "霓虹节拍",
  "壁炉余烬",
  "月光呼吸",
  "自动轮播",
];

export const LIGHT_GROUP_NAMES: readonly string[] = ["流光", "互动", "日常"];

export const LIGHT_GROUPS: readonly (readonly number[])[] = [
  [0, 4, 5, 6, 7, 8],
  [9, 10, 11, 12, 13, 14],
  [15, 16, 1, 2, 17, 3],
];

export const LIGHT_COLORS: readonly (readonly string[])[] = [
  ["#ff6292", "#ffbc63", "#c3e870", "#4ee4ab", "#61bfff", "#b886ff"],
  ["#71efc7"],
  ["#ffc268"],
  ["#525872"],
  ["#6472ff", "#537bff", "#39bbd9", "#4ef7bc", "#65dfda", "#ab88ff"],
  ["#4077ee", "#28ade9", "#51f2df", "#c5fbff", "#67dffc", "#5490ff"],
  ["#fc83a6", "#ffacc9", "#ffe2d4", "#ffabce", "#ef87ba", "#d877ba"],
  ["#393e73", "#5151a7", "#767be9", "#8bbaff", "#b9deff", "#ffffff"],
  ["#895eff", "#c474ff", "#ff98db", "#967dff", "#5eacff", "#84f5ff"],
  ["#496e63", "#86c463", "#fff487", "#98ec79", "#536f4d", "#e2fd99"],
  ["#993965", "#d74175", "#ff7890", "#ff9d9d", "#f6537e", "#c14875"],
  ["#ff7750", "#ffa949", "#ffe285", "#6cf7c9", "#56b5ff", "#e586ff"],
  ["#f88956", "#ffb76c", "#ffe5a1", "#75e7ff", "#46c7ff", "#4894ff"],
  ["#5369af", "#48a7da", "#69dee7", "#b1ffff", "#59c5f1", "#786ceb"],
  ["#fc579f", "#d556ff", "#667bff", "#44fcff", "#8eff73", "#ffc759"],
  ["#a1303d", "#f55130", "#fa752d", "#ffca6a", "#ff9b45", "#db4828"],
  ["#57679e", "#6d85c9", "#9ebaf1", "#a1a3df", "#8378b2", "#686399"],
  ["#61f2d0", "#7ed3ff", "#b79cff", "#ffa8dc", "#ffb574", "#ffea93"],
];

export function lightGroupForMode(mode: number): number {
  for (let g = 0; g < LIGHT_GROUPS.length; g++) {
    if (LIGHT_GROUPS[g]!.includes(mode)) return g;
  }
  return 0;
}
