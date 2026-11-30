import fs from 'fs'
import fetch from 'node-fetch'

// --- SISTEMA DE GUARDADO PARA GRUPOS ---
const DB_FILE = './database.json'
let db = { chatsActivos: [], chatsApagados: [], gruposActivos: [], actividad: {}, ultimaConexion: {} }

if (fs.existsSync(DB_FILE)) {
    try {
        let dbGuardada = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'))
        db = { ...db, ...dbGuardada }
    } catch (e) {
        console.log('Error leyendo la base de datos, creando una nueva...')
    }
}
fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2))

function guardar() {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2))
}

let mensajesBot = new Set()

// --- COMANDOS (Solo para activar el modo guardián en grupos) ---
let handler = async (m, { text }) => {
  let opcion = (text || '').trim().toLowerCase()
  
  if (opcion === 'on' && m.isGroup) {
    if (!db.gruposActivos) db.gruposActivos = [];
    if (!db.gruposActivos.includes(m.chat)) db.gruposActivos.push(m.chat)
    guardar()
    await m.reply('🛡️ *Modo Guardián activado en este grupo.*')
  } else if (opcion === 'off' && m.isGroup) {
    db.gruposActivos = db.gruposActivos.filter(c => c !== m.chat)
    guardar()
    await m.reply('🛑 *Modo Guardián desactivado en este grupo.*')
  }
}

handler.before = async function (m, { conn }) {
  // 1. Ignorar mensajes del propio bot o comandos
  if (m.key?.id && mensajesBot.has(m.key.id)) return
  if (!m.text && !m.message?.sticker) return
  if (/^[.#/!]/.test(m.text || '')) return

  // --- GUARDAR ACTIVIDAD (Para inactivos) ---
  if (m.isGroup) {
      let sender = m.sender
      db.actividad[sender] = (db.actividad[sender] || 0) + 1
      db.ultimaConexion[sender] = Date.now()
      guardar()
  }

  // --- MODERACIÓN DE GRUPOS ---
  if (m.isGroup && db.gruposActivos.includes(m.chat)) {
      if (m.message?.sticker) {
          await conn.sendMessage(m.chat, { delete: m.key })
          await conn.sendMessage(m.chat, { text: `⚠️ @${m.sender.split('@')[0]}, los stickers no están permitidos en este grupo.`, mentions: [m.sender] })
          return
      }
      
      let ahora = Date.now()
      let grupo = await conn.groupMetadata(m.chat)
      let participantes = grupo.participants.map(p => p.id)
      
      for (let p of participantes) {
          let ultimaVez = db.ultimaConexion[p] || ahora
          let diasInactivo = (ahora - ultimaVez) / (1000 * 60 * 60 * 24)
          
          if (diasInactivo >= 5 && diasInactivo < 6) {
              await conn.sendMessage(m.chat, { text: `👋 @${p.split('@')[0]}, llevas 5 días sin hablar. ¡Participa o serás eliminado mañana!`, mentions: [p] })
          } else if (diasInactivo >= 6) {
              await conn.groupParticipantsUpdate(m.chat, [p], 'remove')
          }
      }
      return // Si es un grupo activo, no responde con IA
  }

  // --- RESPUESTAS PRIVADAS (Atención al Cliente Automático) ---
  if (m.isGroup) return 

  // Si el mensaje lo envía el propio dueño del bot, no responde
  let chatId = (m.chat || '').split('@')[0]
  let numBot = (conn.user?.id || '').split(':')[0].split('@')[0]
  if (chatId === numBot || m.fromMe) return 

  try {
    await conn.sendPresenceUpdate('composing', m.chat)
    
    // Instrucción para la IA (Atención al cliente de Antonio)
    let instruccion = `Eres un asistente virtual de atención al cliente muy educado y profesional. 
    Tu jefe (Antonio) está ocupado o desconectado en este momento. 
    Responde al mensaje del cliente de forma amable, dile que su mensaje ha sido recibido y que en cuanto Antonio pueda, le responderá personalmente.
    Sé breve, natural y no des información falsa. Mensaje del cliente: ${m.text}`

    let urlAPI = `https://api.delirius.store/ai/gpt?text=${encodeURIComponent(instruccion)}` 
    
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    let res = await fetch(urlAPI, { signal: controller.signal })
    clearTimeout(timeoutId)

    let json = await res.json()
    let respuesta = json.data || json.result || json.message || '¡Hola! Soy el asistente virtual de Antonio. En este momento él está ocupado, pero tu mensaje ha sido recibido. Te responderá en cuanto pueda. ¡Gracias por tu paciencia! 🙏'

    let enviado = await m.reply(respuesta)
    if (enviado?.key?.id) mensajesBot.add(enviado.key.id)
    
  } catch (e) {
    console.error("Error en la IA:", e)
    // Este es el mensaje de respaldo si la IA falla (Ya dice Antonio)
    let enviado = await m.reply('¡Hola! Soy el asistente virtual de Antonio. En este momento él está ocupado, pero tu mensaje ha sido recibido. Te responderá en cuanto pueda. ¡Gracias por tu paciencia! 🙏')
    if (enviado?.key?.id) mensajesBot.add(enviado.key.id)
  }
}

handler.command = /^(autopriv)$/i
export default handler
