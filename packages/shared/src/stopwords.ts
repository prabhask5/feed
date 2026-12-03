// Words too common to say anything about a year (spec 12), for the languages a journal is
// most likely kept in. All are as the tokenizer folds them: lower case, no accents.
//
// A language's little words are another language's real ones ("die", "war", "son", "come",
// "door"), so the lists are never applied together. Each thought is taken to be in the
// language whose little words it uses most, and only that language's are left out of it.
const list = (words: string) => new Set(words.split(/\s+/).filter(Boolean));

export const STOP_WORDS: Record<string, ReadonlySet<string>> = {
  en: list(`a about after again all also am an and any are as at be because been before being but by can could did do does
    doing don down each even for from get go going got had has have having he her here hers him his how i if in into is it
    its just like me more most much my no nor not now of off on once one only or other our out over own really s same she
    so some still such t than that the their them then there these they this those through to too under until up very was
    we were what when where which while who why will with would you your`),
  es: list(`al algo alguna alguno ante antes aqui asi aun aunque bien cada casi como con contra cual cuando de del desde donde
    dos el ella ellas ellos en entre era eran eres es esa esas ese eso esos esta estaba estan estar estas este esto estos
    estoy fue fueron ha habia hace hacia han has hasta hay la las le les lo los mas me mi mientras mis mucho muy nada ni no
    nos nosotros nuestra nuestro o os otra otro para pero poco por porque que quien se sea ser si sido siempre sin sobre
    solo somos son soy su sus tambien tan tanto te tengo ti tiene todo todos tu tus un una uno unos usted ustedes va vez
    y ya yo`),
  fr: list(`a ai alors au aussi autre aux avait avec avoir bien ca car ce cela ces cet cette chez comme d dans de des deux
    donc dont du elle elles en encore entre es est et etait ete etre eu fait faire il ils j je l la le les leur leurs lui
    ma mais me meme mes moi moins mon n ne ni nos notre nous on ont ou par parce pas peu plus pour qu quand que quel quelle
    qui s sa sans se ses si son sont suis sur ta te tes toi ton tous tout toute toutes tres tu un une vos votre vous y`),
  de: list(`aber als also am an auch auf aus bei bin bis bist da damit dann das dass dein deine dem den denn der des dich die
    dies diese diesem diesen dieser dir doch dort du durch ein eine einem einen einer eines er es etwas euch euer fur
    gegen gewesen hab habe haben hat hatte hatten hier ich ihm ihn ihr ihre im in ins ist ja jetzt kann kein keine man mein
    meine mich mir mit nach nicht nichts noch nun nur ob oder ohne sehr sein seine sich sie sind so uber um und uns unser
    unter vom von vor war waren was weil wenn wer werde werden wie wieder will wir wird wo zu zum zur`),
  pt: list(`a ao aos aquela aquele as ate com como da das de dela dele deles depois do dos e ela elas ele eles em entre era
    eram essa esse esta estao estar estas estava este estou eu foi foram ha isso isto ja la lhe mais mas me mesmo meu
    minha muito na nao nas nem no nos nossa nosso num numa o os ou para pela pelo por porque qual quando que quem sao se
    seja sem ser seu seus so sua suas tambem te tem tenho ter teu toda todo todos tu tua um uma voce voces`),
  it: list(`a ad agli ai al alla alle allo anche ancora avere aveva c che chi ci cio come con cosi cui da dal dalla dalle
    dei del della delle dello di dove due e ed era erano essere fa fra gia gli ha hai hanno ho i il in io l la le lei li
    lo loro lui ma me mi mia mie miei mio molto ne negli nei nel nella nelle no noi non nostra nostro o ogni per perche
    piu poi quale quando quella quelle quelli quello questa queste questi questo se sei senza si sia siamo sono sta
    stato su sua sue sui sul sulla suo suoi tra tu tua tuo tutti tutto un una uno va vi voi`),
  nl: list(`aan al alles als altijd andere ben bij daar dan dat de der deze die dit doch doen door dus een eens en er ge
    geen geweest haar had heb hebben heeft hem het hier hij hoe hun iemand iets ik in is ja je kan kon kunnen maar me meer
    men met mij mijn moet na naar niet niets nog nu of om omdat onder ons ook op over reeds te tegen toch toen tot u uit
    uw van veel voor want waren was wat we wel werd wezen wie wij wil worden wordt zal ze zelf zich zij zijn zo zonder
    zou`),
};

const LANGUAGES = Object.keys(STOP_WORDS);
const ENGLISH = LANGUAGES.indexOf("en");
/** For each little word, the languages it is one in, as bits: one lookup for a word, not seven. */
const IN = new Map<string, number>();
LANGUAGES.forEach((language, bit) => {
  for (const word of STOP_WORDS[language] as ReadonlySet<string>)
    IN.set(word, (IN.get(word) ?? 0) | (1 << bit));
});

/**
 * The little words of the language a thought is written in. A thought is English unless
 * another language's little words are at least three of its words and more of them than
 * English's are: a short thought, or one with a foreign word or two in it, stays English.
 */
export function stopWordsOf(words: readonly string[]): ReadonlySet<string> {
  const hits = new Array<number>(LANGUAGES.length).fill(0);
  for (const word of words) {
    const bits = IN.get(word);
    if (bits === undefined) continue;
    for (let bit = 0; bit < hits.length; bit++) if (bits & (1 << bit)) hits[bit]!++;
  }
  let best = ENGLISH;
  for (let bit = 0; bit < hits.length; bit++) {
    if (bit === ENGLISH) continue;
    const n = hits[bit] as number;
    if (n >= 3 && n > (hits[ENGLISH] as number) && (best === ENGLISH || n > (hits[best] as number)))
      best = bit;
  }
  return STOP_WORDS[LANGUAGES[best] as string] as ReadonlySet<string>;
}
