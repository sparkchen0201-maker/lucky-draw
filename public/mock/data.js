// Shared fake data for the style mockups. Not connected to any database.
window.MOCK = {
  event: { title: '2027 薰衣草森林 旺年會', sub: '謝謝大家這一年的辛苦', date: '2027 年 1 月 22 日' },
  checkedIn: 118, people: 133,
  // prize currently on stage (name draw)
  namePrize: { theme: '手心裡的日常風景', name: 'NTCRI 鶯歌手作茶杯組', amount: 1800, qty: 5, left: 5, sponsor: '' },
  nameWinners: [
    { name: '王小明', dept: '資訊部', table: '3', emp: 'T001' },
    { name: '陳佳穎', dept: '新社園區', table: '7', emp: 'T014' },
    { name: '林承恩', dept: '行銷部', table: '2', emp: 'T022' },
    { name: '歐陽怡君', dept: '尖石園區', table: '11', emp: 'T037' },
    { name: '張俊傑', dept: '營運部', table: '5', emp: 'T049' },
  ],
  // top prize, single winner, long gift name for stress test
  topPrize: { theme: '把一整年好好收藏', name: '董事長加碼 Dyson V15 Detect Absolute 無線吸塵器', amount: 30000, qty: 1, left: 1, sponsor: '董事長加碼' },
  topWinner: { name: '鄭柏宇', dept: '人資部', table: '4', emp: 'T012' },
  // number draw
  numberPrize: { theme: '生活補給的一點餘裕', name: '全聯禮券', amount: 500, qty: 25, left: 0, sponsor: '' },
  numMax: 133,
  usedBefore: [3, 9, 18, 27, 31, 44, 52, 60, 66, 77, 85, 99, 104, 117, 128],
  numberWinners: [106, 13, 42, 88, 47, 38, 39, 123, 40, 114, 2, 98, 125, 37, 101, 19, 1, 65, 59, 53, 10, 84, 72, 95, 32],
  prizes: [
    { order: 1, theme: '生活補給的一點餘裕', name: '全聯禮券', type: '一般', amount: 500, qty: 25, won: 25 },
    { order: 2, theme: '被收藏的時光片段', name: '工藝之美 郵摺', type: '一般', amount: 800, qty: 10, won: 4 },
    { order: 3, theme: '手心裡的日常風景', name: 'NTCRI 鶯歌手作茶杯組', type: '一般', amount: 1800, qty: 5, won: 0 },
    { order: 4, theme: '', name: '四獎 禮券', type: '一般', amount: 3000, qty: 5, won: 0 },
    { order: 5, theme: '把一整年好好收藏', name: '董事長加碼 Dyson V15 Detect Absolute 無線吸塵器', type: '加碼', amount: 30000, qty: 1, won: 0 },
  ],
  phone: { name: '陳佳穎', emp: 'T014', prizeTheme: '手心裡的日常風景', prizeName: 'NTCRI 鶯歌手作茶杯組', amount: 1800, now: '手心裡的日常風景', nowWinners: ['王小明', '陳佳穎', '林承恩', '歐陽怡君', '張俊傑'] },
  cheers: ['加油！', '恭喜！', '好想要！', '老闆加碼！'],
};
