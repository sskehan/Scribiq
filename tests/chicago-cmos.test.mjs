import { citeSource, bibEntry, end } from '../src/js/cite/chicago.js';
const plain = (h) => String(h).replace(/<em>/g,'*').replace(/<\/em>/g,'*').replace(/&amp;/g,'&');
const N=(s,l='')=>plain(end(citeSource(s,'full',l))), Sh=(s,l='')=>plain(end(citeSource(s,'short',l))), B=(s)=>plain(bibEntry(s)||'(none)');
const T=[
 ['book 1', {type:'book',fields:{authors:'Smith, Zadie',title:'Swing Time',publisher:'Penguin Press',date:'2016'}}, '315-316',
  '*Zadie Smith, *Swing Time* (Penguin Press, 2016), 315–16.'.slice(1),'Smith, *Swing Time*, 315–16.','Smith, Zadie. *Swing Time*. Penguin Press, 2016.'],
 ['book 2', {type:'book',fields:{authors:'Grazer, Brian\nFishman, Charles',title:'A Curious Mind: The Secret to a Bigger Life',publisher:'Simon & Schuster',date:'2015'}}, '12',
  'Brian Grazer and Charles Fishman, *A Curious Mind: The Secret to a Bigger Life* (Simon & Schuster, 2015), 12.','Grazer and Fishman, *Curious Mind*, 12.','Grazer, Brian, and Charles Fishman. *A Curious Mind: The Secret to a Bigger Life*. Simon & Schuster, 2015.'],
 ['book 3', {type:'book',fields:{authors:'Lay, Kenneth\nSmith, Jane\nDoe, John',title:'Three Authors Book',publisher:'Pub',date:'2020'}}, '5',
  'Kenneth Lay et al., *Three Authors Book* (Pub, 2020), 5.','Lay et al., *Three Authors Book*, 5.','Lay, Kenneth, Jane Smith, and John Doe. *Three Authors Book*. Pub, 2020.'],
 ['translated', {type:'book',fields:{authors:'Lahiri, Jhumpa',title:'In Other Words',editors:'Goldstein, Ann',edRole:'trans',publisher:'Alfred A. Knopf',date:'2016'}}, '146',
  'Jhumpa Lahiri, *In Other Words*, trans. Ann Goldstein (Alfred A. Knopf, 2016), 146.','Lahiri, *In Other Words*, 146.','Lahiri, Jhumpa. *In Other Words*. Translated by Ann Goldstein. Alfred A. Knopf, 2016.'],
 ['edited', {type:'book',fields:{editors:'Doe, Jane',title:'Collected Essays',publisher:'Pub',date:'2010',edition:'2'}}, '7',
  'Jane Doe, ed., *Collected Essays*, 2nd ed. (Pub, 2010), 7.','Doe, *Collected Essays*, 7.','Doe, Jane, ed. *Collected Essays*. 2nd ed. Pub, 2010.'],
 ['chapter', {type:'chapter',fields:{authors:'Thoreau, Henry David',title:'Walking',container:'The Making of the American Essay',editors:"D'Agata, John",publisher:'Graywolf Press',date:'2016',pages:'167-195'}}, '177-178',
  'Henry David Thoreau, “Walking,” in *The Making of the American Essay*, ed. John D’Agata (Graywolf Press, 2016), 177–78.','Thoreau, “Walking,” 177–78.','Thoreau, Henry David. “Walking.” In *The Making of the American Essay*, edited by John D’Agata. Graywolf Press, 2016.'],
 ['journal', {type:'journal',fields:{authors:'Satterfield, Susan',title:'Livy and the Pax Deum',container:'Classical Philology',volume:'111',issue:'2',date:'April 2016',pages:'165-176',doi:'10.1086/685810'}}, '170',
  'Susan Satterfield, “Livy and the Pax Deum,” *Classical Philology* 111, no. 2 (2016): 170, https://doi.org/10.1086/685810.','Satterfield, “Livy,” 170.','Satterfield, Susan. “Livy and the Pax Deum.” *Classical Philology* 111, no. 2 (2016): 165–76. https://doi.org/10.1086/685810.'],
 ['news', {type:'newspaper',fields:{authors:'Mead, Rebecca',title:'The Prophet of Dystopia',container:'New Yorker',date:'2017-04-17'}}, '43',
  'Rebecca Mead, “The Prophet of Dystopia,” *New Yorker*, 17 April 2017, p. 43.','Mead, “Prophet of Dystopia,” *New Yorker*, 17 April 2017, p. 43.','Mead, Rebecca. “The Prophet of Dystopia.” *New Yorker*, 17 April 2017.'],
 ['news unsigned', {type:'newspaper',fields:{title:'Wreck of the Albatross',container:'Argus',place:'Melbourne',date:'1869-06-23'}}, '',
  '“Wreck of the Albatross,” *Argus* (Melbourne), 23 June 1869.','“Wreck of the Albatross,” *Argus*, 23 June 1869.','“Wreck of the Albatross.” *Argus* (Melbourne), 23 June 1869.'],
 ['web', {type:'website',fields:{title:'Privacy Policy',container:'Privacy & Terms',publisher:'Google',modified:'2017-04-17',url:'https://policies.google.com/privacy',accessed:'2017-05-01'}}, '',
  '“Privacy Policy,” Privacy & Terms, Google, last modified 17 April 2017, https://policies.google.com/privacy.','“Privacy Policy.”','“Privacy Policy.” Privacy & Terms, Google. Last modified 17 April 2017. https://policies.google.com/privacy.'],
 ['web undated', {type:'website',fields:{title:'History of the Society',publisher:'Royal Humane Society of Australasia',url:'https://example.org/h',accessed:'2026-07-08'}}, '',
  '“History of the Society,” Royal Humane Society of Australasia, accessed 8 July 2026, https://example.org/h.','“History of the Society.”','“History of the Society.” Royal Humane Society of Australasia. Accessed 8 July 2026. https://example.org/h.'],
 ['thesis', {type:'thesis',fields:{authors:'Rutz, Cynthia Lillian',title:'King Lear and Its Folktale Analogues',degree:'PhD diss.',university:'University of Chicago',date:'2013'}}, '99-100',
  'Cynthia Lillian Rutz, “King Lear and Its Folktale Analogues” (PhD diss., University of Chicago, 2013), 99–100.','Rutz, “King Lear,” 99–100.','Rutz, Cynthia Lillian. “King Lear and Its Folktale Analogues.” PhD diss., University of Chicago, 2013.'],
 ['ship in title', {type:'book',fields:{authors:'Lubbock, Basil',title:'The Voyage of the *Albatross*',publisher:'Brown',date:'1922'}}, '',
  'Basil Lubbock, *The Voyage of the Albatross* (Brown, 1922).','Lubbock, *Voyage of the Albatross*.','Lubbock, Basil. *The Voyage of the Albatross*. Brown, 1922.'],
 ['quote in title', {type:'journal',fields:{authors:'Doe, Jane',title:'"No Instance like the Present": The Trial of Arthur Hodge',container:'Caribbean Quarterly',volume:'5',date:'1990'}}, '12',
  'Jane Doe, “‘No Instance like the Present’: The Trial of Arthur Hodge,” *Caribbean Quarterly* 5 (1990): 12.','Doe, “No Instance like the Present,” 12.','Doe, Jane. “‘No Instance like the Present’: The Trial of Arthur Hodge.” *Caribbean Quarterly* 5 (1990).'],
];
let fails=0;
for (const [name,s,l,n,sh,b] of T){ const r=[N(s,l),Sh(s,l),B(s)], e=[n,sh,b];
  r.forEach((x,i)=>{ if(x!==e[i]){fails++; console.log(`FAIL ${name} [${['note','short','bib'][i]}]\n  got: ${x}\n  exp: ${e[i]}`);} }); }
if (fails) process.exitCode = 1;
console.log('fails', fails, 'of', T.length*3);
