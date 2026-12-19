/**
 * H18 Spanish. English text is the key; a missing Spanish entry falls back to English, so nothing ever shows blank.
 * Covered now: customer screens (home, request form, job page, payment, receipts, account), the dispatcher pay page,
 * the Dispute & Refund Policy, sign-in and the main navigation. Provider and admin screens stay English for the pilot.
 * Translations are a first pass: have a native speaker check them before launch.
 */
export type Lang = "en" | "es";
const KEY = "hbt_lang";
export const getLang = (): Lang => (typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "es" ? "es" : "en");
export function setLang(l: Lang) { localStorage.setItem(KEY, l); document.documentElement.lang = l; }
if (typeof document !== "undefined") document.documentElement.lang = getLang();

const ES: Record<string, string> = {
  // Navigation
  "Home": "Inicio", "Search": "Buscar", "My requests": "Mis solicitudes", "Messages": "Mensajes", "Account": "Cuenta", "Sign out": "Cerrar sesión",
  "Sign out of this device": "Cerrar sesión en este dispositivo", "Language": "Idioma", "English": "English", "Español": "Español",
  // Job status
  "Waiting for a provider": "Esperando proveedor", "Accepted": "Aceptada", "On the way": "En camino", "In progress": "En proceso", "Done": "Terminado",
  "Quote sent": "Cotización enviada", "Quote declined": "Cotización rechazada", "Paid (Protected Payment)": "Pagado (Pago Protegido)", "Cancelled": "Cancelada",
  "No one accepted in time": "Nadie aceptó a tiempo", "Payment waiting for check": "Pago en verificación", "Payment code rejected": "Código de pago rechazado",
  "Dispute opened": "Disputa abierta", "Dispute decided": "Disputa resuelta", "Parts and tools listed": "Piezas y herramientas listas", "Arrival check": "Revisión de llegada",
  // Home
  "What does your truck need?": "¿Qué necesita su camión?", "🚨 Request help now": "🚨 Pedir ayuda ahora", "Active requests": "Solicitudes activas", "Book again": "Reservar de nuevo",
  "Repair": "Reparación", "Towing": "Grúa", "Tires": "Llantas", "Hi": "Hola",
  // Request form
  "Request help": "Pedir ayuda", "How urgent?": "¿Qué tan urgente?", "🚨 Urgent (roadside)": "🚨 Urgente (en carretera)", "📅 Planned": "📅 Programado",
  "Providers have 10 minutes to accept.": "Los proveedores tienen 10 minutos para aceptar.", "Providers have 24 hours to accept.": "Los proveedores tienen 24 horas para aceptar.",
  "Service": "Servicio", "Truck type": "Tipo de camión", "Year, make, model (optional)": "Año, marca, modelo (opcional)",
  "Unit # (optional)": "Número de unidad (opcional)", "VIN (optional)": "VIN (opcional)",
  "17 characters. Goes on the receipt so your fleet can match the invoice.": "17 caracteres. Aparece en el recibo para que su flota pueda cuadrar la factura.",
  "What's happening? (tap all that fit)": "¿Qué está pasando? (toque todo lo que aplique)", "This helps the provider bring the right parts and tools the first time.": "Así el proveedor trae las piezas y herramientas correctas desde la primera vez.",
  "What's wrong?": "¿Qué falla?", "Photos (optional)": "Fotos (opcional)", "Where is the truck?": "¿Dónde está el camión?", "📍 Use GPS": "📍 Usar GPS", "Locating…": "Ubicando…",
  "Tap the map to move the pin. Your exact spot and phone are shared only with the provider who accepts.": "Toque el mapa para mover el pin. Su ubicación exacta y su teléfono solo se comparten con el proveedor que acepte.",
  "Landmark or address (optional)": "Referencia o dirección (opcional)", "Send to nearby providers": "Enviar a proveedores cercanos", "Send to this provider": "Enviar a este proveedor", "Sending…": "Enviando…",
  "Yes": "Sí", "No": "No", "Can the truck move under its own power?": "¿El camión puede moverse por sí solo?", "Is it loaded?": "¿Está cargado?", "Is the driver in a safe spot?": "¿El conductor está en un lugar seguro?",
  // Requests
  "Active": "Activas", "Job history": "Historial", "No active requests": "No hay solicitudes activas", "No past jobs yet": "Aún no hay trabajos anteriores",
  "⬇️ Download all receipts (CSV)": "⬇️ Descargar todos los recibos (CSV)", "← My requests": "← Mis solicitudes", "Timeline": "Historial del trabajo", "Profile": "Perfil",
  // Payment
  "Price & payment": "Precio y pago", "Total price": "Precio total", "No HeyBigTruck fees. Taxes, if any, shown at payment.": "Sin tarifas de HeyBigTruck. Los impuestos, si hay, se muestran al pagar.",
  "Service (provider's price)": "Servicio (precio del proveedor)", "Ask for a new quote": "Pedir otra cotización",
  "The provider will send a price here. You approve and pay in the app.": "El proveedor enviará un precio aquí. Usted lo aprueba y paga en la app.",
  "How do you want to pay?": "¿Cómo quiere pagar?", "Card": "Tarjeta", "Bank (ACH)": "Banco (ACH)", "Fleet money code": "Código de pago de flota", "Split": "Dividir",
  "Approve & pay": "Aprobar y pagar", "Money code issuer": "Emisor del código", "Money code": "Código", "Amount on the money code ($)": "Monto con el código ($)", "Rest on card": "Resto con tarjeta",
  "Big job: bank transfer (ACH) usually costs your fleet less than a card.": "Trabajo grande: la transferencia bancaria (ACH) normalmente le cuesta menos a su flota que una tarjeta.",
  "Use bank (ACH)": "Usar banco (ACH)",
  "HeyBigTruck checks every money code with the issuer before the provider is paid. This usually takes a few minutes.": "HeyBigTruck verifica cada código con el emisor antes de pagarle al proveedor. Normalmente toma unos minutos.",
  "Demo: nothing is charged and no card or bank details are collected.": "Demo: no se cobra nada y no se piden datos de tarjeta ni de banco.",
  "📤 Send to dispatcher": "📤 Enviar al despachador", "Dispatcher's name": "Nombre del despachador", "Dispatcher's mobile (to text the link)": "Celular del despachador (para enviar el enlace)",
  "Create payment link": "Crear enlace de pago", "Copy link": "Copiar enlace", "Link copied": "Enlace copiado",
  "Your dispatcher pays from this link. No account needed. It works once and expires in 24 hours.": "Su despachador paga desde este enlace. No necesita cuenta. Funciona una vez y vence en 24 horas.",
  "Awaiting dispatcher payment": "Esperando el pago del despachador", "Send a new link": "Enviar un enlace nuevo",
  "Receipt": "Recibo", "🧾 Receipt": "🧾 Recibo", "Print or save as PDF": "Imprimir o guardar como PDF", "⬇️ Download CSV": "⬇️ Descargar CSV", "← Back to the job": "← Volver al trabajo",
  "Billed to:": "Facturado a:", "Provider:": "Proveedor:", "Job:": "Trabajo:", "Truck:": "Camión:", "Paid by:": "Pagado por:", "Included:": "Incluye:",
  // Protected Payment + disputes
  "🔒 Protected Payment": "🔒 Pago Protegido",
  "Pay through HeyBigTruck and your payment is covered by our Dispute & Refund Policy. Payments made outside the app are not protected.": "Pague a través de HeyBigTruck y su pago está cubierto por nuestra Política de Disputas y Reembolsos. Los pagos fuera de la app no están protegidos.",
  "Dispute & Refund Policy": "Política de Disputas y Reembolsos", "Something wrong with this job?": "¿Algo salió mal con este trabajo?", "Open a dispute": "Abrir una disputa",
  "What went wrong?": "¿Qué salió mal?", "Tell us what happened": "Cuéntenos qué pasó", "Send dispute": "Enviar disputa", "Close": "Cerrar",
  "Work not done": "No se hizo el trabajo", "Charged more than the approved quote": "Cobraron más de la cotización aprobada", "Provider didn't show up": "El proveedor no llegó",
  "Same problem came back within 7 days": "El mismo problema volvió en 7 días", "Charged twice": "Cobro doble", "Other": "Otro",
  "Dispute open. HeyBigTruck is reviewing it and will decide within 5 business days.": "Disputa abierta. HeyBigTruck la está revisando y decidirá en 5 días hábiles.",
  // Account
  "Fleet details": "Datos de la flota", "Company": "Empresa", "Trucks in your fleet": "Camiones en su flota", "Dispatcher name": "Nombre del despachador",
  "Dispatcher mobile": "Celular del despachador", "Dispatcher email": "Correo del despachador", "Save": "Guardar", "Saved": "Guardado", "Name": "Nombre", "Verified phone": "Teléfono verificado",
  // Pay page
  "Approve and pay for a truck job": "Aprobar y pagar un trabajo de camión", "Your name": "Su nombre", "Pay": "Pagar",
  "This link has expired. Ask the driver to send a new one.": "Este enlace venció. Pida al conductor que envíe uno nuevo.",
  "The provider changed the price. Ask the driver to send a new link.": "El proveedor cambió el precio. Pida al conductor que envíe un enlace nuevo.",
  "Paid. Thank you!": "Pagado. ¡Gracias!", "Requested by": "Solicitado por", "Unit #": "Unidad", "VIN": "VIN",
  "Payment sent. HeyBigTruck is checking the money code.": "Pago enviado. HeyBigTruck está verificando el código.",
};

export function t(en: string): string { return getLang() === "es" ? ES[en] ?? en : en; }
