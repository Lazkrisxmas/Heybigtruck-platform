/**
 * Landing page copy, English and Spanish (LP1, LP7, LP8, LP9, LP10, approved 2026-12-11).
 * Every claim here must match what the app does today or what Kris has decided. Rules:
 *  - no city names and no demo or pilot wording (LP17); say "launching soon";
 *  - drivers and fleets pay no fees; providers pay only a % of completed jobs (Dec 10 2026), and the % is not stated until Kris sets it;
 *  - no unverified numbers ("minutes", provider counts, reviews).
 * Spanish is a first pass: have a native speaker check it before launch.
 */
import { brand } from "../../../shared/brand";

export type Lang = "en" | "es";
type QA = [string, string];

export interface Copy {
  nav: { how: string; fleets: string; shops: string; faq: string; join: string };
  hero: { kicker: string; h1: string; sub: string; honesty: string; doorClient: string; doorClientSub: string; doorProvider: string; doorProviderSub: string; phoneLabel: string };
  join: { titleClient: string; titleProvider: string; titleJoined: string; leadClient: string; leadProvider: string; zipWhy: string };
  form: { client: string; provider: string; name: string; zip: string; company: string; iAm: string; myBusiness: string; services: string; phone: string; email: string;
    hint: string; submitClient: string; submitProvider: string; busy: string; legalPrefix: string; privacy: string; terms: string; legalSuffix: string;
    errContact: string; errRole: string; errService: string; smsTitle: string; emailTitle: string };
  recall: { title: string; lead: string; year: string; make: string; model: string; go: string; busy: string; none: string; found: (n: number) => string;
    mayApply: string; source: string; remedy: string; parkIt: string; appNote: string };
  how: { title: string; steps: [string, string, string][] };
  why: { title: string; cards: [string, string][] };
  fleets: { title: string; lead: string; items: [string, string][]; cta: string; caption: string };
  shops: { title: string; lead: string; money: string; offerTitle: string; offer: string; needTitle: string; needs: string[]; cta: string };
  shots: { title: string; label: string; tabClient: string; tabProvider: string; client: string[]; provider: string[] };
  faq: { title: string; tabClient: string; tabProvider: string; client: QA[]; provider: QA[] };
  ask: { title: string; lead: string; name: string; contact: string; question: string; send: string; busy: string; done: string };
  closing: { title: string; lead: string };
  foot: { support: string; phone: string; privacy: string; terms: string; disputes: string; honesty: string };
  joined: { onList: string; applied: string; place: string; founding: string; foundingBody: string; pollThanks: string; refClient: (n: number) => string; refProvider: string;
    nobody: string; joinedN: (n: number) => string; startOver: string; counters: (p: number, c: number) => string };
  poll: { title: string; optional: string; pickAll: string; interview: string; yes: string; no: string; send: string; busy: string };
  share: { copy: string; copied: string; text: string; sms: string; fb: string; email: string; label: string };
  sticky: string;
}

const EN: Copy = {
  nav: { how: "How it works", fleets: "For fleets", shops: "For shops", faq: "FAQ", join: "Join the waitlist" },
  hero: {
    kicker: "Launching soon",
    h1: "Truck down? Get repair, tires or towing from screened shops.",
    sub: "Free for drivers and fleets. See the price before work starts, then pay securely in the app.",
    honesty: brand.honesty,
    doorClient: "I need truck service", doorClientSub: "Drivers, owner-operators and fleets",
    doorProvider: "I run a shop or tow truck", doorProviderSub: "Become a Founding Provider",
    phoneLabel: "App preview",
  },
  join: {
    titleClient: "Get early access", titleProvider: "Become a Founding Provider", titleJoined: "Your spot",
    leadClient: "Join free. You'll hear the launch date first, and you can move up the list by inviting other drivers.",
    leadProvider: "Apply now. Founding Providers are screened first and get jobs first when we open in their area.",
    zipWhy: "We ask for your ZIP so we know where to open first.",
  },
  form: {
    client: "I need truck service", provider: "I run a shop or tow truck", name: "Your name", zip: "ZIP code", company: "Business name",
    iAm: "I'm a", myBusiness: "My business is a", services: "Services you offer", phone: "Mobile number", email: "Email",
    hint: "Phone or email is enough. We never sell your details.",
    submitClient: "Join the waitlist", submitProvider: "Apply as a Founding Provider", busy: "Joining…",
    legalPrefix: "By joining you agree to our", privacy: "Privacy Notice", terms: "Terms", legalSuffix: "You can leave the list at any time.",
    errContact: "Enter an email or a US mobile number so we can reach you.", errRole: "Pick what describes you best.", errService: "Pick at least one service you offer.",
    smsTitle: "Texts (optional)", emailTitle: "Emails (optional)",
  },
  recall: {
    title: "Check your truck for safety recalls, free",
    lead: "Type the year, make and model. We look it up in the U.S. government's public recall database (NHTSA). No sign-up needed.",
    year: "Year", make: "Make", model: "Model", go: "Check recalls", busy: "Checking…",
    none: "No recalls found for that year, make and model. Check the spelling, or try the model name on your registration.",
    found: (n) => `${n} recall${n === 1 ? "" : "s"} found for this year, make and model`,
    mayApply: "These recalls may apply to your truck. Only the manufacturer or NHTSA can confirm whether one is open on your exact truck (by VIN). Recall repairs are free at an authorized dealer.",
    source: "Source: NHTSA (U.S. Department of Transportation).", remedy: "Fix", parkIt: "Park it: do not drive until repaired",
    appNote: "In the app, your Truck File decodes your VIN, saves your trucks and reminds you about recalls and service.",
  },
  how: {
    title: "How it works for drivers and fleets",
    steps: [
      ["Request help", "Pick repair, towing or tires, add your unit number and drop your location.", "/landing/c2-request.webp"],
      ["Screened shops nearby are alerted", "Every screened provider nearby gets the job at the same time. You see who accepts, their trust score, and you can call them.", "/landing/c4-accepted.webp"],
      ["Approve the price and pay in the app", "The shop sends its price before work starts. You approve it and pay by card in the app, with no added fees. The receipt is saved to your truck's file.", "/landing/c6-truck-file.webp"],
    ],
  },
  why: {
    title: "Why HeyBigTruck",
    cards: [
      ["Screened shops", "Every provider sends business documents and insurance by type. We check USDOT records on the FMCSA SAFER site where they apply."],
      ["Free for drivers, price first", "Drivers and fleets pay no fees. The shop's price is in the app before work starts, and you decide."],
      ["Fair alerts", "Every screened shop nearby is alerted at the same time. No one can pay for a better spot."],
      ["Protected Payment", "Pay in the app and you're covered by our Dispute & Refund Policy, with a 7-day window to open a dispute."],
    ],
  },
  fleets: {
    title: "Built for fleets and dispatchers",
    lead: "Small fleets need records, not more phone calls.",
    items: [
      ["Unit numbers on every job", "Each request carries the unit number and VIN, so invoices match the truck."],
      ["Send-to-dispatcher pay link", "The driver sends a secure one-time link. The dispatcher pays without an account."],
      ["Receipts by unit, with CSV", "Every receipt is saved to the job and the truck. Download all jobs as a spreadsheet."],
      ["Truck File", "Recalls and DOT and service reminders for each truck, in one place."],
    ],
    cta: "Join as a fleet", caption: "Truck File: recalls and service reminders per unit.",
  },
  shops: {
    title: "For shops and tow operators",
    lead: "Repair shops, mobile mechanics, tire services and tow operators.",
    money: "No sign-up fee and no monthly fee. Customers pay in the app. Our percentage is deducted automatically and the rest is paid out to you. Every payout shows the job price, our percentage and what you receive.",
    offerTitle: "Founding Provider launch offer",
    offer: "Founding Providers are screened first and get jobs first when we open in their area. The launch offer on our percentage will be announced before launch.",
    needTitle: "What you need to apply",
    needs: ["Business details", "Insurance certificates by type: general liability; garagekeepers for repair and tire work; on-hook for towing", "USDOT number where it applies", "Photos of your trucks or shop"],
    cta: "Apply as a Founding Provider",
  },
  shots: {
    title: "See the app", label: "App preview · sample data",
    tabClient: "I'm a driver or fleet", tabProvider: "I run a shop or tow truck",
    client: ["One tap when your truck is down.", "Unit number and location go with every request.", "Every screened shop nearby is alerted at once.",
      "See who accepted, their trust score, and call them.", "Messages stay with the job, in the app.", "Your Truck File keeps recalls and service reminders."],
    provider: ["Apply once. We check your documents and insurance.", "Jobs near you, straight to your phone.", "You set the price for every job.",
      "Location and phone unlock when you accept.", "Chat with the customer in the app.", "Build your rating with every completed job."],
  },
  faq: {
    title: "Questions", tabClient: "Drivers and fleets", tabProvider: "Shops and tow operators",
    client: [
      ["What is HeyBigTruck?", "An app that connects truck drivers and fleets with screened repair shops, tire services and tow operators. We find the fix; we don't own the shops."],
      ["When does it start?", "Soon. Waitlist members hear the launch date and location before anyone else."],
      ["What does it cost?", "HeyBigTruck is free for drivers and fleets. Joining the waitlist is free, and you can leave the list at any time."],
      ["What services are available?", "Repair, tires and towing for trucks and equipment."],
      ["How are shops screened?", "Each provider submits business documents and insurance by type (general liability for all; garagekeepers for repair and tire shops; on-hook for towing). We also check USDOT records on the FMCSA SAFER site where they apply. Ratings from completed jobs appear on each profile."],
      ["Will I know the price first?", "Yes. The shop sends its price in the app before work starts, and you choose whether to accept it."],
      ["How do I pay?", "You pay by card in the app after you approve the work. HeyBigTruck adds no fee to your bill; the price you approve is the price you pay. Card details are handled by our payment processor, not stored by us."],
      ["What if the job goes wrong?", "Payments made in the app are covered by our Dispute & Refund Policy. You can open a dispute within 7 days, and we aim to decide within 5 business days. Payments made outside the app are not covered."],
      ["Can my fleet keep records?", "Yes. Fleets can add unit numbers to every job, send a secure pay link to a dispatcher, keep receipts on each unit's file, and download records as a spreadsheet."],
      ["Is it in Spanish?", "Yes. The app and this page have an English / Spanish switch."],
      ["What do you do with my information?", "We use it to contact you about the launch and to plan where to open. We do not sell it. You can ask us to delete it at any time. See our Privacy Notice."],
    ],
    provider: [
      ["What is a Founding Provider?", "One of the first screened providers to join before launch. Founding Providers get jobs first when we open in their area, plus a launch offer on our percentage that we'll announce before launch."],
      ["What does it cost?", "No sign-up fee and no monthly fee. HeyBigTruck keeps a percentage of each completed job, deducted automatically from the customer's payment. We'll publish the percentage before launch."],
      ["How do I pay HeyBigTruck?", "You don't send us anything. Our percentage comes out of each payment before your payout, and every payout shows the job price, our percentage and the amount you receive."],
      ["How do I get paid by customers?", "Customers pay by card in the app, and the payout goes to your bank account. Payout timing will be listed in the provider agreement before launch."],
      ["How do jobs reach me?", "Requests near you arrive as an alert on your phone, with the service, the truck and the distance. You choose to accept or pass. The exact location and phone number unlock when you accept."],
      ["Does anyone pay for a better spot?", "No. Every screened provider nearby is alerted at the same time. Placement is not for sale."],
      ["What do I need to apply?", "Business details, insurance certificates by type, a USDOT number where it applies, and photos of your trucks or shop."],
      ["Can I set my own prices?", "Yes. You price each job, and the customer approves your price before work starts."],
      ["What area can I cover?", "You set your service radius and the services you offer."],
      ["Who do I contact with questions?", `Use the question form on this page, or email ${brand.supportEmail}.`],
    ],
  },
  ask: { title: "Ask us a question", lead: "A person on our team reads every question and answers by email or text.", name: "Your name", contact: "Email or mobile number",
    question: "Your question", send: "Send question", busy: "Sending…", done: "Thanks. We got your question and will answer soon." },
  closing: { title: "Be first to know when we launch.", lead: "Join free in under a minute. Shops and tow operators: apply to be a Founding Provider." },
  foot: { support: "Support", phone: "Phone line coming soon", privacy: "Privacy Notice", terms: "Terms", disputes: "Dispute & Refund Policy", honesty: brand.honesty },
  joined: {
    onList: "You're on the list", applied: "Application received", place: "your place in line",
    founding: "Founding Provider application",
    foundingBody: "We'll contact you to check your documents, insurance and trucks. Founding Providers get jobs first when we open in their area.",
    pollThanks: "Thanks for your answers. They decide what we launch first.",
    refClient: (n) => `Move up ${n} places for every friend who joins`, refProvider: "Know another good shop or tow operator? Send them your link",
    nobody: "Nobody has joined with your link yet.", joinedN: (n) => `${n} ${n === 1 ? "person has" : "people have"} joined with your link.`, startOver: "Not you? Start over",
    counters: (p, c) => `${p} providers and ${c} drivers and fleets have joined so far`,
  },
  poll: { title: "Three quick taps to shape what we build first", optional: "(optional)", pickAll: "Pick all that apply",
    interview: "Can we call you for a 10-minute chat?", yes: "Yes, call me", no: "No thanks", send: "Send my answers", busy: "Saving…" },
  share: { copy: "Copy", copied: "Copied", text: "I joined the HeyBigTruck waitlist for screened truck repair, towing and tires. Join with my link:",
    sms: "Text a friend", fb: "Share on Facebook", email: "Email", label: "Your invite link" },
  sticky: "Join the waitlist",
};

const ES: Copy = {
  nav: { how: "Cómo funciona", fleets: "Para flotas", shops: "Para talleres", faq: "Preguntas", join: "Unirme a la lista" },
  hero: {
    kicker: "Muy pronto",
    h1: "¿Camión parado? Reparación, llantas o grúa con talleres verificados.",
    sub: "Gratis para choferes y flotas. Vea el precio antes de que empiece el trabajo y pague seguro en la app.",
    honesty: "Nosotros encontramos la solución. No somos dueños de los talleres.",
    doorClient: "Necesito servicio para mi camión", doorClientSub: "Choferes, dueños-operadores y flotas",
    doorProvider: "Tengo un taller o una grúa", doorProviderSub: "Sea Proveedor Fundador",
    phoneLabel: "Vista previa de la app",
  },
  join: {
    titleClient: "Acceso anticipado", titleProvider: "Sea Proveedor Fundador", titleJoined: "Su lugar",
    leadClient: "Únase gratis. Sabrá la fecha de lanzamiento primero y puede subir en la lista invitando a otros choferes.",
    leadProvider: "Aplique ahora. Los Proveedores Fundadores se verifican primero y reciben trabajos primero cuando abrimos en su zona.",
    zipWhy: "Le pedimos su código postal para saber dónde abrir primero.",
  },
  form: {
    client: "Necesito servicio", provider: "Tengo taller o grúa", name: "Su nombre", zip: "Código postal", company: "Nombre del negocio",
    iAm: "Soy", myBusiness: "Mi negocio es", services: "Servicios que ofrece", phone: "Celular", email: "Correo electrónico",
    hint: "Basta con teléfono o correo. Nunca vendemos sus datos.",
    submitClient: "Unirme a la lista", submitProvider: "Aplicar como Proveedor Fundador", busy: "Enviando…",
    legalPrefix: "Al unirse acepta nuestro", privacy: "Aviso de Privacidad", terms: "Términos", legalSuffix: "Puede salir de la lista cuando quiera.",
    errContact: "Escriba un correo o un celular de EE. UU. para poder contactarle.", errRole: "Elija lo que mejor le describe.", errService: "Elija al menos un servicio.",
    smsTitle: "Mensajes de texto (opcional)", emailTitle: "Correos (opcional)",
  },
  recall: {
    title: "Revise gratis si su camión tiene llamados a revisión (recalls)",
    lead: "Escriba el año, la marca y el modelo. Lo buscamos en la base pública de recalls del gobierno de EE. UU. (NHTSA). No necesita registrarse.",
    year: "Año", make: "Marca", model: "Modelo", go: "Buscar recalls", busy: "Buscando…",
    none: "No encontramos recalls para ese año, marca y modelo. Revise cómo lo escribió o use el modelo que aparece en su registro.",
    found: (n) => `${n} recall${n === 1 ? "" : "s"} para este año, marca y modelo`,
    mayApply: "Estos recalls podrían aplicar a su camión. Solo el fabricante o NHTSA pueden confirmar si hay uno abierto en su camión (por VIN). La reparación de un recall es gratis en un distribuidor autorizado.",
    source: "Fuente: NHTSA (Departamento de Transporte de EE. UU.).", remedy: "Solución", parkIt: "Estaciónelo: no lo maneje hasta repararlo",
    appNote: "En la app, su Expediente del Camión decodifica su VIN, guarda sus camiones y le recuerda recalls y servicios.",
  },
  how: {
    title: "Cómo funciona para choferes y flotas",
    steps: [
      ["Pida ayuda", "Elija reparación, grúa o llantas, agregue su número de unidad y marque su ubicación.", "/landing/c2-request.webp"],
      ["Avisamos a los talleres verificados cercanos", "Todos los proveedores verificados cerca reciben el trabajo al mismo tiempo. Usted ve quién acepta, su puntaje de confianza, y puede llamarle.", "/landing/c4-accepted.webp"],
      ["Apruebe el precio y pague en la app", "El taller envía su precio antes de empezar. Usted lo aprueba y paga con tarjeta en la app, sin cargos extra. El recibo queda guardado en el expediente de su camión.", "/landing/c6-truck-file.webp"],
    ],
  },
  why: {
    title: "Por qué HeyBigTruck",
    cards: [
      ["Talleres verificados", "Cada proveedor envía documentos del negocio y seguros por tipo. Revisamos el USDOT en el sitio SAFER de FMCSA cuando aplica."],
      ["Gratis para choferes, precio primero", "Choferes y flotas no pagan cargos. El precio del taller está en la app antes de empezar, y usted decide."],
      ["Avisos justos", "Todos los talleres verificados cerca reciben el aviso al mismo tiempo. Nadie puede pagar por un mejor lugar."],
      ["Pago Protegido", "Pague en la app y quedará cubierto por nuestra Política de Disputas y Reembolsos, con 7 días para abrir una disputa."],
    ],
  },
  fleets: {
    title: "Hecho para flotas y despachadores",
    lead: "Las flotas pequeñas necesitan registros, no más llamadas.",
    items: [
      ["Número de unidad en cada trabajo", "Cada solicitud lleva el número de unidad y el VIN, para que la factura cuadre con el camión."],
      ["Enlace de pago para el despachador", "El chofer envía un enlace seguro de un solo uso. El despachador paga sin crear cuenta."],
      ["Recibos por unidad, con CSV", "Cada recibo queda en el trabajo y en el camión. Descargue todos los trabajos en una hoja de cálculo."],
      ["Expediente del Camión", "Recalls y recordatorios de DOT y servicio para cada camión, en un solo lugar."],
    ],
    cta: "Unirme como flota", caption: "Expediente del Camión: recalls y recordatorios por unidad.",
  },
  shops: {
    title: "Para talleres y operadores de grúa",
    lead: "Talleres, mecánicos móviles, servicios de llantas y operadores de grúa.",
    money: "Sin cuota de inscripción y sin mensualidad. El cliente paga en la app. Nuestro porcentaje se descuenta automáticamente y el resto se le deposita. Cada pago muestra el precio del trabajo, nuestro porcentaje y lo que usted recibe.",
    offerTitle: "Oferta de lanzamiento para Proveedores Fundadores",
    offer: "Los Proveedores Fundadores se verifican primero y reciben trabajos primero cuando abrimos en su zona. La oferta de lanzamiento sobre nuestro porcentaje se anunciará antes del lanzamiento.",
    needTitle: "Qué necesita para aplicar",
    needs: ["Datos del negocio", "Certificados de seguro por tipo: responsabilidad general; garagekeepers para reparación y llantas; on-hook para grúas", "Número USDOT cuando aplique", "Fotos de sus camiones o taller"],
    cta: "Aplicar como Proveedor Fundador",
  },
  shots: {
    title: "Vea la app", label: "Vista previa · datos de ejemplo",
    tabClient: "Soy chofer o flota", tabProvider: "Tengo taller o grúa",
    client: ["Un toque cuando su camión se para.", "El número de unidad y la ubicación van en cada solicitud.", "Todos los talleres verificados cerca reciben el aviso a la vez.",
      "Vea quién aceptó, su puntaje de confianza, y llámele.", "Los mensajes quedan con el trabajo, en la app.", "Su Expediente del Camión guarda recalls y recordatorios."],
    provider: ["Aplique una vez. Revisamos sus documentos y seguros.", "Trabajos cerca de usted, directo a su teléfono.", "Usted pone el precio de cada trabajo.",
      "La ubicación y el teléfono se ven al aceptar.", "Hable con el cliente en la app.", "Gane calificaciones con cada trabajo terminado."],
  },
  faq: {
    title: "Preguntas", tabClient: "Choferes y flotas", tabProvider: "Talleres y grúas",
    client: [
      ["¿Qué es HeyBigTruck?", "Una app que conecta a choferes y flotas con talleres, servicios de llantas y grúas verificados. Nosotros encontramos la solución; no somos dueños de los talleres."],
      ["¿Cuándo empieza?", "Pronto. Quienes están en la lista sabrán la fecha y el lugar antes que nadie."],
      ["¿Cuánto cuesta?", "HeyBigTruck es gratis para choferes y flotas. Unirse a la lista es gratis y puede salir cuando quiera."],
      ["¿Qué servicios hay?", "Reparación, llantas y grúa para camiones y equipo."],
      ["¿Cómo verifican a los talleres?", "Cada proveedor envía documentos del negocio y seguros por tipo (responsabilidad general para todos; garagekeepers para reparación y llantas; on-hook para grúas). También revisamos el USDOT en el sitio SAFER de FMCSA cuando aplica. Las calificaciones de trabajos terminados aparecen en cada perfil."],
      ["¿Sabré el precio antes?", "Sí. El taller envía su precio en la app antes de empezar, y usted decide si lo acepta."],
      ["¿Cómo pago?", "Paga con tarjeta en la app después de aprobar el trabajo. HeyBigTruck no agrega cargos; el precio que aprueba es el que paga. Los datos de la tarjeta los maneja nuestro procesador de pagos; nosotros no los guardamos."],
      ["¿Y si el trabajo sale mal?", "Los pagos hechos en la app están cubiertos por nuestra Política de Disputas y Reembolsos. Puede abrir una disputa dentro de 7 días y buscamos decidir en 5 días hábiles. Los pagos fuera de la app no están cubiertos."],
      ["¿Mi flota puede llevar registros?", "Sí. Las flotas pueden poner el número de unidad en cada trabajo, enviar un enlace de pago seguro al despachador, guardar recibos por unidad y descargar registros en una hoja de cálculo."],
      ["¿Está en español?", "Sí. La app y esta página tienen un botón de inglés / español."],
      ["¿Qué hacen con mi información?", "La usamos para avisarle del lanzamiento y planear dónde abrir. No la vendemos. Puede pedirnos borrarla cuando quiera. Vea nuestro Aviso de Privacidad."],
    ],
    provider: [
      ["¿Qué es un Proveedor Fundador?", "Uno de los primeros proveedores verificados antes del lanzamiento. Reciben trabajos primero cuando abrimos en su zona, y una oferta de lanzamiento sobre nuestro porcentaje que anunciaremos antes del lanzamiento."],
      ["¿Cuánto cuesta?", "Sin cuota de inscripción y sin mensualidad. HeyBigTruck se queda con un porcentaje de cada trabajo terminado, descontado automáticamente del pago del cliente. Publicaremos el porcentaje antes del lanzamiento."],
      ["¿Cómo le pago a HeyBigTruck?", "No nos envía nada. Nuestro porcentaje sale de cada pago antes de su depósito, y cada depósito muestra el precio del trabajo, nuestro porcentaje y lo que usted recibe."],
      ["¿Cómo me pagan los clientes?", "Los clientes pagan con tarjeta en la app y el depósito va a su cuenta de banco. Los plazos de pago estarán en el acuerdo de proveedor antes del lanzamiento."],
      ["¿Cómo me llegan los trabajos?", "Las solicitudes cerca de usted llegan como aviso a su teléfono, con el servicio, el camión y la distancia. Usted acepta o pasa. La ubicación exacta y el teléfono se ven al aceptar."],
      ["¿Alguien paga por un mejor lugar?", "No. Todos los proveedores verificados cerca reciben el aviso al mismo tiempo. Los lugares no se venden."],
      ["¿Qué necesito para aplicar?", "Datos del negocio, certificados de seguro por tipo, número USDOT cuando aplique y fotos de sus camiones o taller."],
      ["¿Puedo poner mis precios?", "Sí. Usted pone el precio de cada trabajo y el cliente lo aprueba antes de empezar."],
      ["¿Qué zona puedo cubrir?", "Usted elige su radio de servicio y los servicios que ofrece."],
      ["¿A quién le pregunto?", `Use el formulario de preguntas en esta página o escriba a ${brand.supportEmail}.`],
    ],
  },
  ask: { title: "Háganos una pregunta", lead: "Una persona de nuestro equipo lee cada pregunta y contesta por correo o texto.", name: "Su nombre", contact: "Correo o celular",
    question: "Su pregunta", send: "Enviar pregunta", busy: "Enviando…", done: "Gracias. Recibimos su pregunta y le contestaremos pronto." },
  closing: { title: "Sea el primero en saber cuándo lanzamos.", lead: "Únase gratis en menos de un minuto. Talleres y grúas: apliquen para ser Proveedores Fundadores." },
  foot: { support: "Soporte", phone: "Línea telefónica muy pronto", privacy: "Aviso de Privacidad", terms: "Términos", disputes: "Política de Disputas y Reembolsos", honesty: "Nosotros encontramos la solución. No somos dueños de los talleres." },
  joined: {
    onList: "Ya está en la lista", applied: "Solicitud recibida", place: "su lugar en la fila",
    founding: "Solicitud de Proveedor Fundador",
    foundingBody: "Le contactaremos para revisar sus documentos, seguros y camiones. Los Proveedores Fundadores reciben trabajos primero cuando abrimos en su zona.",
    pollThanks: "Gracias por sus respuestas. Deciden qué lanzamos primero.",
    refClient: (n) => `Suba ${n} lugares por cada amigo que se una`, refProvider: "¿Conoce otro buen taller o grúa? Envíele su enlace",
    nobody: "Nadie se ha unido con su enlace todavía.", joinedN: (n) => `${n} ${n === 1 ? "persona se ha unido" : "personas se han unido"} con su enlace.`, startOver: "¿No es usted? Empezar de nuevo",
    counters: (p, c) => `Hasta ahora se han unido ${p} proveedores y ${c} choferes y flotas`,
  },
  poll: { title: "Tres toques rápidos para decidir qué construimos primero", optional: "(opcional)", pickAll: "Elija todas las que apliquen",
    interview: "¿Podemos llamarle para platicar 10 minutos?", yes: "Sí, llámenme", no: "No, gracias", send: "Enviar respuestas", busy: "Guardando…" },
  share: { copy: "Copiar", copied: "Copiado", text: "Me uní a la lista de HeyBigTruck para reparación, grúa y llantas con talleres verificados. Únase con mi enlace:",
    sms: "Enviar por texto", fb: "Compartir en Facebook", email: "Correo", label: "Su enlace de invitación" },
  sticky: "Unirme a la lista",
};

export const COPY: Record<Lang, Copy> = { en: EN, es: ES };

/** Client screenshots (C1-C6) and provider screenshots (P1-P6), captured from the app with no demo banner and no payment-fee screens (LP4). */
export const SHOTS = {
  client: ["c1-home", "c2-request", "c3-alerted", "c4-accepted", "c5-on-the-way", "c6-truck-file"],
  provider: ["p1-documents", "p2-job-alerts", "p3-send-quote", "p4-job-unlocked", "p5-messages", "p6-profile"],
};
