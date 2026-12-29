export const KINDS = ['animal', 'thing', 'food', 'place', 'nature', 'person', 'action'] as const
export type Kind = (typeof KINDS)[number]
export interface Word { en: string; es: string; kind: Kind; level: number; /** Everything that counts as right. */ all: string[] }

/** By kind, then easy, medium and hard. `shown/also right = lo mismo/en español`. */
const LIST: Record<Kind, [string, string, string]> = {
  animal: [
    'cat/kitty=gato/gatito, dog/puppy=perro/perrito, fish=pez/pescado/peces, snake=víbora/serpiente, bird=pájaro/ave, elephant=elefante, giraffe=jirafa, rabbit/bunny=conejo, spider=araña, snail=caracol, butterfly=mariposa, duck=pato, pig=chancho/cerdo, turtle/tortoise=tortuga, mouse/rat=ratón/rata, bee=abeja',
    'octopus/squid=pulpo, penguin=pingüino, crocodile/alligator=cocodrilo/yacaré, camel=camello, owl=búho/lechuza, shark=tiburón, whale=ballena, frog/toad=rana/sapo, horse=caballo, cow=vaca, monkey=mono, kangaroo=canguro, crab=cangrejo, ant=hormiga, bat=murciélago, jellyfish=medusa',
    'llama/alpaca=llama/alpaca, peacock=pavo real, hedgehog/porcupine=erizo/puercoespín, dolphin=delfín, ostrich=avestruz, seahorse=caballito de mar/hipocampo, wolf=lobo, armadillo=mulita/armadillo, squirrel=ardilla, mosquito=mosquito, dinosaur=dinosaurio, scorpion=escorpión/alacrán, hummingbird=colibrí/picaflor, chameleon=camaleón, sloth=perezoso',
  ],
  thing: [
    'house/home=casa, key=llave, car=auto/coche/carro, chair=silla, table=mesa, umbrella=paraguas, glasses/spectacles=anteojos/lentes/gafas, book=libro, ball=pelota/balón, clock/watch=reloj, hat=sombrero, scissors=tijera, bed=cama, door=puerta, cup/mug=taza, balloon=globo, ladder=escalera, pencil=lápiz',
    'bicycle/bike=bicicleta/bici, guitar=guitarra, candle=vela, camera=cámara, airplane/plane=avión, boat/ship=barco/bote, train=tren, bus=colectivo/autobús/bondi/micro/ómnibus, lamp=lámpara/velador, hammer=martillo, toothbrush=cepillo de dientes, suitcase=valija/maleta, tent=carpa/tienda, kite=barrilete/cometa, headphones=auriculares, backpack=mochila, broom=escoba, anchor=ancla, crown=corona, shoe=zapato/zapatilla',
    'helicopter=helicóptero, submarine=submarino, microscope=microscopio, compass=brújula, parachute=paracaídas, mirror=espejo, sewing machine=máquina de coser, typewriter=máquina de escribir, washing machine=lavarropas/lavadora, traffic light=semáforo, magnet=imán, telescope=telescopio, wheelchair=silla de ruedas, hourglass=reloj de arena, fire extinguisher=matafuegos/extintor, corkscrew=sacacorchos, trophy=trofeo/copa, mattress=colchón, remote control=control remoto',
  ],
  food: [
    'apple=manzana, banana=banana/plátano, egg=huevo, pizza=pizza, ice cream=helado, carrot=zanahoria, cheese=queso, bread=pan, cherry=cereza, grapes=uvas, cake=torta/tarta/pastel, hamburger/burger=hamburguesa',
    'pineapple=ananá/piña, watermelon=sandía, strawberry=frutilla/fresa, hot dog=pancho/perrito caliente, french fries/fries/chips=papas fritas, corn=choclo/maíz, pumpkin=calabaza/zapallo, mushroom=hongo/champiñón, lollipop=chupetín/paleta, coffee=café, spaghetti/pasta/noodles=fideos/espaguetis/tallarines, tomato=tomate, pear=pera, avocado=palta/aguacate',
    'mate=mate, sushi=sushi, popcorn=pochoclo/palomitas/pororó, pancake=panqueque, honey=miel, garlic=ajo, chocolate=chocolate, sandwich=sándwich/sánguche, soup=sopa, empanada=empanada, barbecue/bbq/asado=asado/parrilla, chili/hot pepper=ají picante/chile/ají, salad=ensalada, olive=aceituna',
  ],
  place: [
    'beach=playa, island=isla, castle=castillo, school=escuela/colegio, church=iglesia, bridge=puente, farm=granja, park/square=plaza/parque, road/street=calle/ruta/camino, garden=jardín',
    'lighthouse=faro, hospital=hospital, swimming pool/pool=pileta/piscina, airport=aeropuerto, kitchen=cocina, bathroom=baño, library=biblioteca, zoo=zoológico, circus=circo, windmill=molino, igloo=iglú, supermarket=supermercado, cinema/movie theater=cine, pyramid=pirámide',
    'cemetery/graveyard=cementerio, elevator/lift=ascensor, stadium=estadio/cancha, museum=museo, prison/jail=cárcel/prisión, tunnel=túnel, gas station/petrol station=estación de servicio/gasolinera, playground=juegos/patio de juegos, maze/labyrinth=laberinto, balcony=balcón, restaurant=restaurante/restorán, theater/theatre=teatro',
  ],
  nature: [
    'sun=sol, moon=luna, star=estrella, tree=árbol, flower=flor, cloud=nube, rain=lluvia, mountain=montaña, fire=fuego, leaf=hoja, river=río, rainbow=arcoíris/arco iris',
    'volcano=volcán, cactus=cactus, lightning=rayo/relámpago, snowman=muñeco de nieve, planet/saturn=planeta/saturno, wave=ola, palm tree=palmera, waterfall=cascada/catarata, desert=desierto, forest/woods=bosque, snow/snowflake=nieve/copo de nieve, rose=rosa',
    'tornado/hurricane=tornado/huracán, cave=cueva, earthquake=terremoto, comet/shooting star=cometa/estrella fugaz, eclipse=eclipse, iceberg=iceberg/témpano, sunset/sunrise=atardecer/amanecer, root=raíz, feather=pluma, wind=viento, galaxy=galaxia, spiderweb/web/cobweb=telaraña',
  ],
  person: [
    'baby=bebé, king=rey, queen=reina, clown=payaso, witch=bruja, ghost=fantasma, pirate=pirata, robot=robot, angel=ángel, eye=ojo, hand=mano, foot=pie',
    'doctor=médico/doctor, firefighter/fireman=bombero, astronaut=astronauta, magician/wizard=mago, chef/cook=cocinero/chef, mermaid=sirena, vampire/dracula=vampiro/drácula, police officer/policeman/police=policía, ballerina/dancer=bailarina, skeleton=esqueleto/calavera, mustache/moustache=bigote, heart=corazón, princess=princesa, cowboy=vaquero/gaucho',
    'hairdresser/barber=peluquero/barbero, painter/artist=pintor/artista, thief/burglar=ladrón, twins=mellizos/gemelos, dentist=dentista, referee=árbitro/réferi, bride=novia, grandmother/grandma=abuela, waiter=mozo/camarero, scarecrow=espantapájaros, mummy=momia, alien=extraterrestre/marciano, diver=buzo, brain=cerebro',
  ],
  action: [
    'sleeping/sleep=dormir/durmiendo, swimming/swim=nadar/nadando, running/run=correr/corriendo, eating/eat=comer/comiendo, crying/cry=llorar/llorando, jumping/jump=saltar/saltando, reading/read=leer/leyendo, singing/sing=cantar/cantando',
    'fishing/fish=pescar/pescando, dancing/dance=bailar/bailando, cooking/cook=cocinar/cocinando, skiing/ski=esquiar/esquiando, kissing/kiss=besar/beso/besando, driving/drive=manejar/conducir/manejando, climbing/climb=escalar/trepar/escalando, painting/paint=pintar/pintando, sneezing/sneeze=estornudar/estornudo, shower/showering=ducharse/ducha/bañarse',
    'snoring/snore=roncar/roncando, juggling/juggle=hacer malabares/malabares, skateboarding/skate/skateboard=andar en skate/skate/patineta, brushing teeth/brush teeth=lavarse los dientes/cepillarse los dientes, ironing/iron=planchar/planchando, falling/fall=caerse/caer, whistling/whistle=silbar/silbido, waking up/wake up=despertarse/despertar, getting married/wedding/marry=casarse/casamiento/boda, waiting/wait=esperar/esperando, hugging/hug=abrazar/abrazo, moving house/moving=mudarse/mudanza',
  ],
}
const cut = (text: string, by: string) => text.split(by).map(x => x.trim())
export const WORDS: Word[] = KINDS.flatMap(kind => LIST[kind].flatMap((words, level) => cut(words, ',').map(w => {
  const [en, es] = cut(w, '=').map(side => cut(side, '/'))
  return { en: en[0], es: es[0], kind, level, all: [...en, ...es] }
})))

/** One easy, one medium, one hard, avoiding what was played lately. */
export function choices(used: string[], random: () => number = Math.random): Word[] {
  return [0, 1, 2].map(level => {
    const all = WORDS.filter(w => w.level === level), fresh = all.filter(w => !used.includes(w.en)), from = fresh.length ? fresh : all
    return from[Math.floor(random() * from.length)]
  })
}
