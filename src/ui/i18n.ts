const en = {
  tagline: 'Chat between two phones. No account, and no server of ours.',
  yourName: 'Your name', nameHint: 'The other person will see it',
  showCode: 'Show my code', scanCode: 'Scan a code',
  emptyTitle: 'Nobody on the line yet', emptyText: 'Get together once: one phone shows a code and the other scans it. After that you can write from anywhere.',
  showTitle: 'Scan this with the other phone', showText: 'It works once, for one person. Keep this screen open until they join.',
  waiting: 'Waiting for the other phone', noRelay: 'No relay reachable. Check your connection.',
  copyLink: 'Copy as a link', copied: 'Copied', linkWarning: 'Only send it to someone privately. Whoever opens it first becomes your contact.',
  scanTitle: 'Point at the other phone', noCamera: 'The live camera is not available here. Take a photo of the code, or paste the link.',
  takePhoto: 'Take a photo of the code', photoFailed: 'No code found in that photo. Get closer, keep it sharp and try again.', pasteLink: 'Paste a link', join: 'Connect', badCode: 'That is not a Tincan code.',
  joining: 'Connecting', joinFailed: 'The other phone did not answer. Keep its code on screen and try again.', tryAgain: 'Try again',
  joinAsk: 'Connect with the person who gave you this code?',
  friend: 'Friend', back: 'Back', send: 'Send', message: 'Message', settings: 'Settings', close: 'Close', cancel: 'Cancel',
  direct: 'Connected directly', relay: 'Connected through relays', offline: 'Not here right now', trying: 'Trying a direct line', noNetwork: 'You are offline',
  chatEmpty: 'The line is open. Say something.', waits: 'They will get it if they open Tincan within 7 days.',
  queued: 'Waiting to be sent', sent: 'Sent', delivered: 'Delivered',
  details: 'Connection', route: 'Route', path: 'Network path', delay: 'Round trip', relays: 'Relays reached', safety: 'Safety code',
  safetyText: 'Both phones must show the same number. If they differ, someone else answered the code: remove the contact.',
  localNet: 'same local network', unknown: 'Unknown', remove: 'Remove contact', removeAsk: 'This deletes the conversation from this phone. To write again you will need a new code.', removeYes: 'Remove',
  language: 'Language', theme: 'Theme', system: 'System', light: 'Light', dark: 'Dark',
  otherTab: 'Tincan is open in another tab', otherTabText: 'Only one can hold the line at a time.', useHere: 'Use it here',
  play: 'Play', games: 'Games', jitter: 'Variation', loss: 'Lost', playAgain: 'Play again', youWin: 'You win', youLose: 'You lose',
  gameInvite: '{name} is waiting in {game}', gameWaiting: 'Waiting for {name} to open {game}', pongDirect: 'Pong needs a direct line. Waiting for one.', pongRestarting: 'Starting again',
  echoHint: 'The outline is your paddle after a trip to the other phone and back.',
  pong: 'Pong', pongAbout: 'Real time. Needs a direct line.', generala: 'Generala', generalaAbout: 'Dice, taking turns. The game is saved.', shapes: 'Shapes', shapesAbout: 'First to tap the right shape. First to 5.',
  you: 'You', draw: 'Draw', yourTurn: 'Your turn', theirTurn: '{name} is playing', theirTurnAway: "{name}'s turn, but they are not here. The game is saved.",
  roll: 'Roll', holdHint: 'Tap the dice you want to keep, or pick a row.', pickRow: 'Pick a row.', allHeld: 'Release a die to roll again, or pick a row.', crossOut: 'cross out',
  g_ones: 'Ones', g_twos: 'Twos', g_threes: 'Threes', g_fours: 'Fours', g_fives: 'Fives', g_sixes: 'Sixes', g_straight: 'Straight', g_full: 'Full house', g_poker: 'Four of a kind', g_generala: 'Generala', g_double: 'Double Generala',
  tapShape: 'Tap this shape', getReady: 'Get ready', wrongShape: 'Not that one. One second added.', youFirst: 'You were first', theyFirst: '{name} was first', waitTime: 'Waiting for {name}',
  shapesFair: 'Each phone times its own player, so a slow line does not matter.',
  gameWaitingAny: 'Waiting for someone to join', ready: 'Here: {name}', start: 'Start', watching: 'You are watching. Join the next game.', theyWin: '{name} wins', skipTurn: 'Skip their turn', theirTurnGone: "{name}'s turn, but they left",
  newGroup: 'New group', groupName: 'Group name', groupWho: 'Who is in it (up to 5)', groupNote: 'People who do not know each other will be introduced by your phone. In direct connections, members can see each other’s IP address.', create: 'Create',
  invitedYou: '{name} invites you to this group', accept: 'Join', decline: 'No, thanks', groupMembers: 'Members', groupAsked: 'Invited, no answer yet', addPeople: 'Add people', noOneToAdd: 'All your contacts are already here.', groupFull: 'The group is full: 6 people.',
  leaveGroup: 'Leave group', leaveAsk: 'The conversation will be deleted from this phone. The others keep theirs.', leaveCreator: 'You created this group. Without you, nobody can add or remove people.', leaveYes: 'Leave', removeMember: 'Remove {name}',
  closed: 'You are no longer in this group', alone: 'Nobody else is here yet', hereCount: '{n} of {total} here', deliveredTo: 'Delivered to {n} of {total}', groupSafety: 'Each pair of members has its own safety code. Compare it with someone if you did not scan their code yourself.', creator: 'created the group', groupEmpty: 'The group is open. Say something.',
  broken: 'Tincan could not open its storage', brokenText: 'Private browsing often blocks it. Try a normal window.',
}
const es: typeof en = {
  tagline: 'Chat entre dos teléfonos. Sin cuenta y sin servidor nuestro.',
  yourName: 'Tu nombre', nameHint: 'La otra persona lo va a ver',
  showCode: 'Mostrar código', scanCode: 'Escanear código',
  emptyTitle: 'Todavía no hay nadie en la línea', emptyText: 'Júntense una vez: un teléfono muestra un código y el otro lo escanea. Después se pueden escribir desde cualquier lugar.',
  showTitle: 'Escanealo con el otro teléfono', showText: 'Sirve una sola vez, para una persona. Dejá esta pantalla abierta hasta que se conecte.',
  waiting: 'Esperando al otro teléfono', noRelay: 'No se llega a ningún relay. Revisá tu conexión.',
  copyLink: 'Copiar como enlace', copied: 'Copiado', linkWarning: 'Mandalo solo en privado. El primero que lo abra queda como tu contacto.',
  scanTitle: 'Apuntá al otro teléfono', noCamera: 'La cámara en vivo no está disponible acá. Sacale una foto al código o pegá el enlace.',
  takePhoto: 'Sacarle una foto al código', photoFailed: 'No se encontró un código en esa foto. Acercate, que salga nítida, y probá de nuevo.', pasteLink: 'Pegar un enlace', join: 'Conectar', badCode: 'Ese no es un código de Tincan.',
  joining: 'Conectando', joinFailed: 'El otro teléfono no respondió. Dejá su código en pantalla y probá de nuevo.', tryAgain: 'Probar de nuevo',
  joinAsk: '¿Conectarte con la persona que te dio este código?',
  friend: 'Contacto', back: 'Volver', send: 'Enviar', message: 'Mensaje', settings: 'Ajustes', close: 'Cerrar', cancel: 'Cancelar',
  direct: 'Conexión directa', relay: 'Conectado por relays', offline: 'No está en este momento', trying: 'Probando una línea directa', noNetwork: 'Estás sin conexión',
  chatEmpty: 'La línea está abierta. Decí algo.', waits: 'Le va a llegar si abre Tincan dentro de los próximos 7 días.',
  queued: 'Esperando para enviarse', sent: 'Enviado', delivered: 'Entregado',
  details: 'Conexión', route: 'Ruta', path: 'Camino de red', delay: 'Ida y vuelta', relays: 'Relays alcanzados', safety: 'Código de seguridad',
  safetyText: 'Los dos teléfonos tienen que mostrar el mismo número. Si no coincide, otra persona respondió el código: eliminá el contacto.',
  localNet: 'misma red local', unknown: 'Desconocido', remove: 'Eliminar contacto', removeAsk: 'Esto borra la conversación de este teléfono. Para volver a escribirse van a necesitar un código nuevo.', removeYes: 'Eliminar',
  language: 'Idioma', theme: 'Tema', system: 'Sistema', light: 'Claro', dark: 'Oscuro',
  otherTab: 'Tincan está abierto en otra pestaña', otherTabText: 'Solo una puede tener la línea a la vez.', useHere: 'Usarlo acá',
  play: 'Jugar', games: 'Juegos', jitter: 'Variación', loss: 'Perdidos', playAgain: 'Jugar otra vez', youWin: 'Ganaste', youLose: 'Perdiste',
  gameInvite: '{name} te espera en {game}', gameWaiting: 'Esperando a que {name} abra {game}', pongDirect: 'Pong necesita una línea directa. Esperando una.', pongRestarting: 'Empezando de nuevo',
  echoHint: 'El contorno es tu paleta después de ir al otro teléfono y volver.',
  pong: 'Pong', pongAbout: 'En tiempo real. Necesita una línea directa.', generala: 'Generala', generalaAbout: 'Dados, por turnos. La partida queda guardada.', shapes: 'Formas', shapesAbout: 'Gana quien toca primero la forma correcta. A 5 puntos.',
  you: 'Vos', draw: 'Empate', yourTurn: 'Te toca', theirTurn: 'Está jugando {name}', theirTurnAway: 'Le toca a {name}, pero no está. La partida queda guardada.',
  roll: 'Tirar', holdHint: 'Tocá los dados que querés guardar o elegí una fila.', pickRow: 'Elegí una fila.', allHeld: 'Soltá un dado para volver a tirar o elegí una fila.', crossOut: 'tachar',
  g_ones: 'Unos', g_twos: 'Doses', g_threes: 'Treses', g_fours: 'Cuatros', g_fives: 'Cincos', g_sixes: 'Seises', g_straight: 'Escalera', g_full: 'Full', g_poker: 'Póker', g_generala: 'Generala', g_double: 'Doble Generala',
  tapShape: 'Tocá esta forma', getReady: 'Preparate', wrongShape: 'Esa no. Se suma un segundo.', youFirst: 'Llegaste primero', theyFirst: '{name} llegó primero', waitTime: 'Esperando a {name}',
  shapesFair: 'Cada teléfono mide a su jugador, así que una línea lenta no influye.',
  gameWaitingAny: 'Esperando a que entre alguien', ready: 'Están: {name}', start: 'Empezar', watching: 'Estás mirando. Entrás en la próxima.', theyWin: 'Gana {name}', skipTurn: 'Saltear su turno', theirTurnGone: 'Le toca a {name}, pero se fue',
  newGroup: 'Grupo nuevo', groupName: 'Nombre del grupo', groupWho: 'Quiénes (hasta 5)', groupNote: 'Tu teléfono presenta a quienes no se conocen. En las conexiones directas, los miembros pueden ver la dirección IP de los demás.', create: 'Crear',
  invitedYou: '{name} te invita a este grupo', accept: 'Entrar', decline: 'No, gracias', groupMembers: 'Miembros', groupAsked: 'Invitados que no respondieron', addPeople: 'Agregar gente', noOneToAdd: 'Todos tus contactos ya están acá.', groupFull: 'El grupo está completo: 6 personas.',
  leaveGroup: 'Salir del grupo', leaveAsk: 'La conversación se borra de este teléfono. Los demás conservan la suya.', leaveCreator: 'Este grupo lo creaste vos. Sin vos, nadie puede agregar ni sacar gente.', leaveYes: 'Salir', removeMember: 'Sacar a {name}',
  closed: 'Ya no estás en este grupo', alone: 'Todavía no hay nadie más', hereCount: '{n} de {total} presentes', deliveredTo: 'Entregado a {n} de {total}', groupSafety: 'Cada par de miembros tiene su propio código de seguridad. Comparalo con quien no hayas escaneado en persona.', creator: 'creó el grupo', groupEmpty: 'El grupo está abierto. Digan algo.',
  broken: 'Tincan no pudo abrir su almacenamiento', brokenText: 'La navegación privada suele bloquearlo. Probá en una ventana normal.',
}
export type Key = keyof typeof en
export type Lang = 'en' | 'es'
export type Theme = 'system' | 'light' | 'dark'

const read = (k: string) => { try { return localStorage.getItem('tincan.' + k) } catch { return null } }
const write = (k: string, v: string) => { try { localStorage.setItem('tincan.' + k, v) } catch { /* private mode */ } }

export const prefs = {
  get lang(): Lang { const l = read('lang') ?? navigator.language.slice(0, 2); return l === 'es' ? 'es' : 'en' },
  set lang(v: Lang) { write('lang', v); applyPrefs() },
  get theme(): Theme { return (read('theme') as Theme) ?? 'system' },
  set theme(v: Theme) { write('theme', v); applyPrefs() },
  get name() { return read('name') ?? '' },
  set name(v: string) { write('name', v.trim().slice(0, 40)) },
}
export function applyPrefs() {
  document.documentElement.lang = prefs.lang
  document.documentElement.dataset.theme = prefs.theme
}
export const t = (k: Key) => (prefs.lang === 'es' ? es : en)[k]
