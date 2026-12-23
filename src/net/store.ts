import type { Role } from './crypto'

export interface Contact {
  id: string
  name: string
  role: Role
  root: Uint8Array
  created: number
  /** Last number given to an outgoing message, last one the peer confirmed, last one received. */
  outSeq: number
  outAck: number
  inSeq: number
  unread: number
  lastAt: number
}

export interface Message {
  contact: string
  dir: 'in' | 'out'
  seq: number
  at: number
  text: string
  /** Outgoing only: at least one relay has kept a copy. */
  relayed?: boolean
}

const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
const finished = (tx: IDBTransaction) => new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = tx.onerror = () => no(tx.error) })

export class Store {
  private constructor(private db: IDBDatabase) {}

  static async open(name = 'tincan'): Promise<Store> {
    const r = indexedDB.open(name, 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('contacts', { keyPath: 'id' })
      r.result.createObjectStore('messages', { keyPath: ['contact', 'dir', 'seq'] })
    }
    return new Store(await req(r))
  }

  contacts(): Promise<Contact[]> { return req(this.db.transaction('contacts').objectStore('contacts').getAll()) }
  contact(id: string): Promise<Contact | undefined> { return req(this.db.transaction('contacts').objectStore('contacts').get(id)) }

  async addContact(c: Pick<Contact, 'id' | 'name' | 'role' | 'root'>): Promise<Contact> {
    const full: Contact = { ...c, created: Date.now(), outSeq: 0, outAck: 0, inSeq: 0, unread: 0, lastAt: Date.now() }
    const tx = this.db.transaction('contacts', 'readwrite')
    tx.objectStore('contacts').put(full)
    await finished(tx)
    return full
  }

  async patch(id: string, change: (c: Contact) => void): Promise<Contact | undefined> {
    const tx = this.db.transaction('contacts', 'readwrite')
    const s = tx.objectStore('contacts')
    const c = await req<Contact | undefined>(s.get(id))
    if (c) { change(c); s.put(c) }
    await finished(tx)
    return c
  }

  async removeContact(id: string) {
    const tx = this.db.transaction(['contacts', 'messages'], 'readwrite')
    tx.objectStore('contacts').delete(id)
    tx.objectStore('messages').delete(IDBKeyRange.bound([id], [id, []]))
    await finished(tx)
  }

  /** Numbers and saves an outgoing message in one transaction, so a number is never reused. */
  async addOutgoing(id: string, text: string): Promise<Message> {
    const tx = this.db.transaction(['contacts', 'messages'], 'readwrite')
    const c = await req<Contact>(tx.objectStore('contacts').get(id))
    const m: Message = { contact: id, dir: 'out', seq: ++c.outSeq, at: Date.now(), text }
    c.lastAt = m.at
    tx.objectStore('contacts').put(c)
    tx.objectStore('messages').put(m)
    await finished(tx)
    return m
  }

  /** Saves the next expected message; returns null if it is not the next one. */
  async addIncoming(id: string, seq: number, text: string): Promise<Message | null> {
    const tx = this.db.transaction(['contacts', 'messages'], 'readwrite')
    const c = await req<Contact | undefined>(tx.objectStore('contacts').get(id))
    let m: Message | null = null
    if (c && seq === c.inSeq + 1) {
      m = { contact: id, dir: 'in', seq, at: Date.now(), text }
      c.inSeq = seq
      c.unread++
      c.lastAt = m.at
      tx.objectStore('contacts').put(c)
      tx.objectStore('messages').put(m)
    }
    await finished(tx)
    return m
  }

  async markRelayed(id: string, seq: number) {
    const tx = this.db.transaction('messages', 'readwrite')
    const s = tx.objectStore('messages')
    const m = await req<Message | undefined>(s.get([id, 'out', seq]))
    if (m) s.put({ ...m, relayed: true })
    await finished(tx)
  }

  outgoingAfter(id: string, seq: number): Promise<Message[]> {
    return req(this.db.transaction('messages').objectStore('messages').getAll(IDBKeyRange.bound([id, 'out', seq + 1], [id, 'out', Infinity])))
  }

  async messages(id: string): Promise<Message[]> {
    const all = await req<Message[]>(this.db.transaction('messages').objectStore('messages').getAll(IDBKeyRange.bound([id], [id, []])))
    return all.sort((a, b) => a.at - b.at || a.seq - b.seq)
  }
}
