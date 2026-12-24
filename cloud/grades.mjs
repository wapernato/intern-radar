const rules=[
 ['Стажёр',/стаж[её]р|стажиров|\bintern(ship)?\b|\btrainee\b/i],
 ['Junior',/младш|начинающ|джун|\b(junior|jr|jun)\b/i],
 ['Middle',/мидл|\b(middle|mid|mdl)\b/i],
 ['Senior',/старш|сеньор|синьор|\b(senior|sr)\b/i],
 ['Lead+',/ведущ|главн|тимлид|руководител|\b(lead|teamlead|principal|staff|head|chief)\b/i]
];
export const levels=[...rules.map(([name])=>name),'Не указан'];
export function grades(title){
 const found=rules.filter(([,re])=>re.test(title)).map(([name])=>name);
 return found.length?found:['Не указан'];
}
export async function prefs(db,uid=1){
 const row=await db.prepare('SELECT grades FROM preferences WHERE id=?').bind(uid).first();
 return row?JSON.parse(row.grades):(uid===1?levels:[]);
}
export async function savePrefs(db,value,uid=1){
 if(!Array.isArray(value)||!value.every(v=>levels.includes(v)))return null;
 const chosen=levels.filter(v=>value.includes(v));
 await db.prepare('INSERT OR REPLACE INTO preferences(id,grades) VALUES(?,?)').bind(uid,JSON.stringify(chosen)).run();
 return chosen;
}
