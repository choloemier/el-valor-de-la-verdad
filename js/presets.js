/**
 * Presets completos de El Valor de la Verdad
 * Incluye Clásico TV 2025 (21 preguntas / 6 niveles),
 * Fiesta Shots & Retos (12 preguntas / 4 niveles) y Express/Parejas (10 preguntas / 4 niveles).
 */

export const DEFAULT_AUDIO_CONFIG = {
  musicVolume: 0.55,
  sfxVolume: 0.85,
  voiceVolume: 0.95,
  muted: false,
  readQuestionsTTS: false,
  suspenseAutoRevealSec: 0, // 0 = manual (conductor presiona V / F o según polígrafo)
  suspenseBeforeVerdictSec: 3.0, // pausa dramática tras "La respuesta es..." antes de revelar
  usePolygraphOnReveal: true,
};

export const PRESETS = {
  clasico2025: {
    id: 'clasico2025',
    label: 'Clásico TV 2025 (21 preguntas · 6 niveles)',
    currencySymbol: 'S/.',
    redButtonsMax: 1,
    levels: [
      { id: 1, name: 'Nivel 1', count: 5, moneyPrize: 'S/. 5,000', extraPrize: '', penalty: '1 shot o penitencia', bedTier: 1 },
      { id: 2, name: 'Nivel 2', count: 5, moneyPrize: 'S/. 10,000', extraPrize: '', penalty: '2 shots', bedTier: 2 },
      { id: 3, name: 'Nivel 3', count: 5, moneyPrize: 'S/. 15,000', extraPrize: '', penalty: '2 shots + verdad extra', bedTier: 3 },
      { id: 4, name: 'Nivel 4', count: 3, moneyPrize: 'S/. 20,000', extraPrize: '', penalty: '3 shots', bedTier: 4 },
      { id: 5, name: 'Nivel 5', count: 2, moneyPrize: 'S/. 25,000', extraPrize: '', penalty: 'Shot doble + reto del grupo', bedTier: 5 },
      { id: 6, name: 'Nivel 6', count: 1, moneyPrize: 'S/. 50,000', extraPrize: '¡Gran Premio!', penalty: 'Paga la siguiente ronda', bedTier: 6 },
    ],
    questions: [
      // Nivel 1 (5)
      { id: 'c1', text: '¿Alguna vez revisaste el celular de tu pareja mientras dormía o no miraba?', truth: 'manual' },
      { id: 'c2', text: '¿Has mentido diciendo "ya estoy saliendo" cuando todavía seguías en pijama?', truth: 'manual' },
      { id: 'c3', text: '¿Te has reído de un chiste malo solo por compromiso o para caerle bien a alguien?', truth: 'manual' },
      { id: 'c4', text: '¿Alguna vez fingiste que no tenías señal para no contestar una llamada?', truth: 'manual' },
      { id: 'c5', text: '¿Has stalkeado a tu ex o a la nueva pareja de tu ex en los últimos tres meses?', truth: 'manual' },
      // Nivel 2 (5)
      { id: 'c6', text: '¿Te ha gustado alguna vez la pareja o el crush de un amigo cercano?', truth: 'manual' },
      { id: 'c7', text: '¿Has escrito un mensaje arriesgado y luego borraste el chat para no dejar rastro?', truth: 'manual' },
      { id: 'c8', text: '¿Alguna vez te escapaste de una reunión inventando una emergencia falsa?', truth: 'manual' },
      { id: 'c9', text: '¿Crees que hoy en día hay alguien en esta sala que te guarda un secreto?', truth: 'manual' },
      { id: 'c10', text: '¿Has besado a alguien de quien al día siguiente te arrepentiste al instante?', truth: 'manual' },
      // Nivel 3 (5)
      { id: 'c11', text: '¿Alguna vez le has dicho "te quiero" a alguien sin sentirlo de verdad?', truth: 'manual' },
      { id: 'c12', text: '¿Te has inventado un viaje, plan o enfermedad para evitar ver a un amigo?', truth: 'manual' },
      { id: 'c13', text: '¿Has hablado mal de alguien que hoy está sentado contigo en esta fiesta?', truth: 'manual' },
      { id: 'c14', text: '¿Volverías con tu ex si nadie se enterara y te jurara que ya cambió?', truth: 'manual' },
      { id: 'c15', text: '¿Alguna vez te has enamorado de dos personas al mismo tiempo?', truth: 'manual' },
      // Nivel 4 (3)
      { id: 'c16', text: '¿Has ocultado una conversación comprometedora poniendo el chat en "archivados" o "modo silencio"?', truth: 'manual' },
      { id: 'c17', text: '¿Te consideras el más mentiroso o dramático de tu grupo de amigos?', truth: 'manual' },
      { id: 'c18', text: '¿Hay algo que hiciste en una fiesta pasada y que juraste que nunca ibas a contar?', truth: 'manual' },
      // Nivel 5 (2)
      { id: 'c19', text: '¿Le fuiste infiel alguna vez a una pareja o estuviste a un paso de serlo?', truth: 'manual' },
      { id: 'c20', text: '¿Te has quedado con ganas de confesarle algo fuerte a alguien de aquí esta misma noche?', truth: 'manual' },
      // Nivel 6 (1)
      { id: 'c21', text: '¿Has contado hoy toda la verdad sin esconder tu secreto más grande frente a tus amigos?', truth: 'manual' },
    ],
    spareQuestions: [
      { id: 'cs1', text: '¿Alguna vez usaste un perfil falso para averiguar algo que no te querían decir?', truth: 'manual' },
      { id: 'cs2', text: '¿Tienes en tu galería una foto o captura que jamás le mostrarías al grupo?', truth: 'manual' },
      { id: 'cs3', text: '¿Alguna vez te arrepentiste de haberle prestado dinero a alguien presente?', truth: 'manual' },
      { id: 'cs4', text: '¿Te has quedado dormido en el peor momento posible?', truth: 'manual' },
    ],
  },

  fiestaShots: {
    id: 'fiestaShots',
    label: 'Fiesta · Shots & Retos (12 preguntas · 4 niveles)',
    currencySymbol: 'S/.',
    redButtonsMax: 2,
    levels: [
      { id: 1, name: 'Nivel 1', count: 3, moneyPrize: 'S/. 20', extraPrize: 'Regalas 1 shot', penalty: 'Tomas 1 shot', bedTier: 1 },
      { id: 2, name: 'Nivel 2', count: 3, moneyPrize: 'S/. 50', extraPrize: 'Regalas 2 shots', penalty: 'Tomas 2 shots', bedTier: 3 },
      { id: 3, name: 'Nivel 3', count: 4, moneyPrize: 'S/. 100', extraPrize: 'Inmunidad + 1 reto al grupo', penalty: 'Shot doble + reto', bedTier: 4 },
      { id: 4, name: 'Nivel 4', count: 2, moneyPrize: 'S/. 200', extraPrize: 'Ronda gratis / Rey de la noche', penalty: '2 shots + mandas un audio al azar', bedTier: 6 },
    ],
    questions: [
      { id: 'f1', text: '¿Alguna vez llegaste a una fiesta solo por el trago gratis o la comida?', truth: 'manual' },
      { id: 'f2', text: '¿Has dicho "hoy tomo tranqui" y terminaste siendo el último en irse?', truth: 'manual' },
      { id: 'f3', text: '¿Te has tomado un shot fingiendo que no te quemó cuando por dentro morías?', truth: 'manual' },
      { id: 'f4', text: '¿Le has escrito borracho a alguien que prometiste no volver a buscar?', truth: 'manual' },
      { id: 'f5', text: '¿Crees que eres mejor bailando de lo que realmente opinan tus amigos?', truth: 'manual' },
      { id: 'f6', text: '¿Te ha gustado alguien que está en esta habitación en este preciso momento?', truth: 'manual' },
      { id: 'f7', text: '¿Has hecho el ridículo en público por querer impresionar a un crush?', truth: 'manual' },
      { id: 'f8', text: '¿Alguna vez dejaste en visto un mensaje importante por pereza y luego culpaste al WiFi?', truth: 'manual' },
      { id: 'f9', text: '¿Has mentido sobre la edad o la cantidad de parejas que has tenido?', truth: 'manual' },
      { id: 'f10', text: '¿Has bloqueado y desbloqueado a la misma persona más de tres veces?', truth: 'manual' },
      { id: 'f11', text: '¿Te irías de viaje mañana mismo con tu ex si te lo paga todo?', truth: 'manual' },
      { id: 'f12', text: '¿Confiesas que en este grupo eres quien guarda el chisme más fuerte?', truth: 'manual' },
    ],
    spareQuestions: [
      { id: 'fs1', text: '¿Has fingido estar ebrio para evitar dar explicaciones al día siguiente?', truth: 'manual' },
      { id: 'fs2', text: '¿Alguna vez cantaste a gritos una canción de desamor en el taxi?', truth: 'manual' },
      { id: 'fs3', text: '¿Has comido algo escondido para no invitarle a nadie?', truth: 'manual' },
    ],
  },

  expressParejas: {
    id: 'expressParejas',
    label: 'Express / Parejas (10 preguntas · 4 niveles)',
    currencySymbol: 'S/.',
    redButtonsMax: 1,
    levels: [
      { id: 1, name: 'Nivel 1', count: 4, moneyPrize: 'S/. 5,000', extraPrize: '1 deseo pequeño', penalty: '1 shot', bedTier: 1 },
      { id: 2, name: 'Nivel 2', count: 3, moneyPrize: 'S/. 15,000', extraPrize: 'Invita la cena', penalty: '2 shots', bedTier: 3 },
      { id: 3, name: 'Nivel 3', count: 2, moneyPrize: 'S/. 20,000', extraPrize: 'Plan romántico elegido', penalty: '2 shots + confesión', bedTier: 5 },
      { id: 4, name: 'Nivel 4', count: 1, moneyPrize: 'S/. 30,000', extraPrize: 'Gran Premio de Pareja', penalty: 'Paga la próxima salida', bedTier: 6 },
    ],
    questions: [
      { id: 'e1', text: '¿Te pusiste celoso alguna vez por un "like" o comentario en redes?', truth: 'manual' },
      { id: 'e2', text: '¿Has revisado con quién estuvo en línea tu pareja hasta tarde?', truth: 'manual' },
      { id: 'e3', text: '¿Alguna vez fingiste estar molesto solo para recibir más atención?', truth: 'manual' },
      { id: 'e4', text: '¿Guardas todavía algún recuerdo o foto de una relación pasada?', truth: 'manual' },
      { id: 'e5', text: '¿Le has ocultado el precio real de algo que te compraste?', truth: 'manual' },
      { id: 'e6', text: '¿Has dudado alguna vez sobre si te cae bien toda la familia de tu pareja?', truth: 'manual' },
      { id: 'e7', text: '¿Crees que eres más intenso en las discusiones que tu pareja?', truth: 'manual' },
      { id: 'e8', text: '¿Alguna vez soñaste con alguien más y preferiste no contarlo?', truth: 'manual' },
      { id: 'e9', text: '¿Has dicho "no pasa nada" cuando en realidad te morías por reclamar?', truth: 'manual' },
      { id: 'e10', text: '¿Sientes que después de hoy se conocen mejor sin miedo a la verdad?', truth: 'manual' },
    ],
    spareQuestions: [
      { id: 'es1', text: '¿Te han dicho alguna vez que roncas y te negaste a creerlo?', truth: 'manual' },
      { id: 'es2', text: '¿Te has comido el postre o la comida que tu pareja guardaba en la refri?', truth: 'manual' },
    ],
  },
};

export function clonePreset(presetId) {
  const base = PRESETS[presetId] || PRESETS.clasico2025;
  return JSON.parse(JSON.stringify(base));
}
