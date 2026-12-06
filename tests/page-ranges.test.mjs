import { abbrevRange, locatorText, titleCase, typo } from '../src/js/cite/chicago.js';
const cases=[['3','10','3–10'],['71','72','71–72'],['96','117','96–117'],['100','104','100–104'],['1100','1113','1100–1113'],['101','108','101–8'],['808','833','808–33'],['1103','1104','1103–4'],['321','328','321–28'],['498','532','498–532'],['1087','1089','1087–89'],['1496','1500','1496–1500'],['11564','11615','11564–615'],['12991','13001','12991–3001'],['172','173','172–73'],['185','186','185–86'],['40','42','40–42']];
let bad=0; for (const [a,b,e] of cases){const r=abbrevRange(a,b); if(r!==e){bad++;console.log('FAIL',a,b,r,e);} } console.log('range fails',bad);
console.log(locatorText('pp. 172-173'), '|', locatorText('fol. 12-13', false), '|', locatorText('vol. 9, p. 343', false));
for (const t of ['a report of the trial of arthur hodge','much ado about nothing','the world beyond the sea','run-of-the-mill answers','anti-intellectual pursuits','zeal without knowledge','a portfolio of causes','life among the stewarts','what it was like to be born']) console.log(titleCase(t));
console.log(typo(`The "Albatross" and the ship's log... ends here...`));
