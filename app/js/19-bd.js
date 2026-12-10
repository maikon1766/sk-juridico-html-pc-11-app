/* =========================================================================
   SK Jurídico — 19-bd.js · 🗄 MEUS DADOS (10/12)
   Banco DE VERDADE no Neon: uma tabela para cada coisa, com nome claro,
   para você (e qualquer IA) entender e consultar:
     sk_clientes · sk_processos · sk_movimentos · sk_publicacoes · sk_chaves
     sk_modelos · sk_ementas · sk_historico · sk_links · sk_codigos · sk_memorias
   • 🤖 O robô liga no banco: cada publicação do DJEN e cada consulta do DataJud
     CRIA o processo, GRAVA os movimentos novos e cria/acha o CLIENTE.
   • Sem internet ou sem banco: guarda numa fila e manda depois, sozinho.
   • 🔐 Chaves da ⚙️ Config vão TRANCADAS com a sua senha (o Neon não lê).
   • 🤖 Perguntar aos dados: a IA escreve a consulta (só LEITURA) e explica.
   O endereço do Neon (postgresql://…) fica SÓ neste aparelho. Nunca cole no chat.
   ========================================================================= */
(function (J) {
  'use strict';
  const E = J.esc, $ = (s) => document.querySelector(s);
  const so = (n) => String(n || '').replace(/\D/g, '');
  const masc = (d) => (d = so(d), d.length === 20 ? d.slice(0, 7) + '-' + d.slice(7, 9) + '.' + d.slice(9, 13) + '.' + d[13] + '.' + d.slice(14, 16) + '.' + d.slice(16) : d);
  const conn = () => J.pref.get('bd:neon', '') || (J.nuvem && J.nuvem.neonConn ? J.nuvem.neonConn() : '') || '';
  const ligado = () => !!(conn() && J.pref.get('bd:ok', false));

  // ── as tabelas (cada uma com explicação gravada no próprio banco: COMMENT) ──
  const TAB = {
    sk_clientes: ['clientes do escritório (nome, CPF, contato, processos). origem: manual, djen ou datajud. confirmar=true quando o robô criou e você ainda não conferiu',
      'id text primary key, nome text, cpf text, telefone text, email text, processos text, origem text, confirmar boolean default false, apagado boolean default false, dados jsonb, criado timestamptz default now(), atualizado timestamptz default now()'],
    sk_processos: ['um processo por linha. numero = só os 20 dígitos do CNJ; cliente_id liga em sk_clientes.id',
      'numero text primary key, numero_fmt text, cliente_id text, tribunal text, classe text, orgao text, assuntos text, partes text, ultima_mov text, ultima_mov_nome text, fonte text, dados jsonb, criado timestamptz default now(), atualizado timestamptz default now()'],
    sk_movimentos: ['andamentos de cada processo (do DataJud e das publicações do DJEN). processo = 20 dígitos; data_hora em ISO',
      "id bigserial primary key, processo text not null, data_hora text not null default '', nome text not null default '', complemento text, fonte text, criado timestamptz default now(), unique (processo, data_hora, nome)"],
    sk_publicacoes: ['intimações e publicações do DJEN/CNJ achadas pelo robô. sessao_inicio/sessao_fim = julgamento virtual, quando houver',
      'id text primary key, processo text, data text, tribunal text, tipo text, orgao text, classe text, texto text, link text, partes text, sessao_inicio text, sessao_fim text, cliente_id text, criado timestamptz default now()'],
    sk_chaves: ['chaves da Config TRANCADAS (AES-GCM) com a senha do advogado. Sem a senha ninguém lê',
      'nome text primary key, cofre text not null, atualizado timestamptz default now()'],
    sk_modelos: ['modelos de peças e documentos', 'id text primary key, titulo text, texto text, dados jsonb, atualizado timestamptz default now()'],
    sk_ementas: ['ementas e jurisprudência guardadas, sempre com o link da fonte', 'id text primary key, titulo text, texto text, tribunal text, fonte_url text, dados jsonb, atualizado timestamptz default now()'],
    sk_historico: ['histórico do que foi feito no app', 'id text primary key, tipo text, titulo text, texto text, dados jsonb, criado timestamptz default now()'],
    sk_links: ['links guardados (do chat ou à mão)', 'id text primary key, titulo text, url text, nota text, origem text, criado timestamptz default now()'],
    sk_codigos: ['códigos guardados (do chat ou à mão)', 'id text primary key, titulo text, linguagem text, codigo text, origem text, criado timestamptz default now()'],
    sk_memorias: ['memórias: coisas que o advogado pediu para lembrar', 'id text primary key, texto text, tags text, origem text, criado timestamptz default now()'],
  };

  async function q(texto, p) { if (!conn()) throw new Error('Ainda sem banco: abra 🗄 Meus dados e conecte o Neon.'); return NuvemNeon.consulta(conn(), texto, p || []); }
  async function criarTabelas() {
    for (const [t, [exp, cols]] of Object.entries(TAB)) {
      await q('create table if not exists ' + t + ' (' + cols + ')');
      await q('comment on table ' + t + " is '" + exp.replace(/'/g, "''") + "'");
    }
    await q('create index if not exists sk_mov_proc on sk_movimentos (processo, data_hora)');
    await q('create index if not exists sk_pub_proc on sk_publicacoes (processo)');
  }

  // ── fila: o que não deu para mandar fica aqui e vai depois ──
  const fila = () => J.pref.get('bd:fila', []);
  const porFila = (op) => { const f = fila(); f.push(op); J.pref.set('bd:fila', f.slice(-3000)); };
  async function aplicar(op) {
    const d = op.d;
    if (op.t === 'cliente') return q('insert into sk_clientes (id, nome, cpf, telefone, email, processos, origem, confirmar, apagado, dados, atualizado) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb, now()) on conflict (id) do update set nome=excluded.nome, cpf=excluded.cpf, telefone=excluded.telefone, email=excluded.email, processos=excluded.processos, confirmar=excluded.confirmar, apagado=excluded.apagado, dados=excluded.dados, atualizado=now()',
      [d.id, d.nome || '', d.cpf || '', d.telefone || '', d.email || '', d.processos || '', d.origem || 'manual', !!d.confirmar, !!d.apagado, JSON.stringify(d)]);
    if (op.t === 'proc') return q('insert into sk_processos (numero, numero_fmt, cliente_id, tribunal, classe, orgao, assuntos, partes, ultima_mov, ultima_mov_nome, fonte, dados) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb) on conflict (numero) do update set ' +
      "cliente_id=coalesce(nullif(excluded.cliente_id,''), sk_processos.cliente_id), tribunal=coalesce(nullif(excluded.tribunal,''), sk_processos.tribunal), classe=coalesce(nullif(excluded.classe,''), sk_processos.classe), orgao=coalesce(nullif(excluded.orgao,''), sk_processos.orgao), assuntos=coalesce(nullif(excluded.assuntos,''), sk_processos.assuntos), partes=coalesce(nullif(excluded.partes,''), sk_processos.partes), " +
      "ultima_mov=greatest(coalesce(sk_processos.ultima_mov,''), coalesce(excluded.ultima_mov,'')), ultima_mov_nome=case when coalesce(excluded.ultima_mov,'') >= coalesce(sk_processos.ultima_mov,'') then coalesce(nullif(excluded.ultima_mov_nome,''), sk_processos.ultima_mov_nome) else sk_processos.ultima_mov_nome end, atualizado=now()",
      [d.numero, masc(d.numero), d.cliente_id || '', d.tribunal || '', d.classe || '', d.orgao || '', d.assuntos || '', d.partes || '', d.ultima_mov || '', d.ultima_mov_nome || '', d.fonte || '', JSON.stringify(d.dados || {})]);
    if (op.t === 'movs') return q("insert into sk_movimentos (processo, data_hora, nome, complemento, fonte) select x->>'p', coalesce(x->>'d',''), coalesce(x->>'n',''), x->>'c', x->>'f' from jsonb_array_elements($1::jsonb) x on conflict do nothing returning id", [JSON.stringify(d)]);
    if (op.t === 'pub') return q('insert into sk_publicacoes (id, processo, data, tribunal, tipo, orgao, classe, texto, link, partes, sessao_inicio, sessao_fim, cliente_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict (id) do nothing returning id',
      [d.id, d.processo, d.data || '', d.tribunal || '', d.tipo || '', d.orgao || '', d.classe || '', d.texto || '', d.link || '', d.partes || '', d.sessao_inicio || '', d.sessao_fim || '', d.cliente_id || '']);
    if (op.t === 'item') { const c = TAB[d.tabela] ? d : null; if (!c) return; const k = Object.keys(d.linha); return q('insert into ' + d.tabela + ' (' + k.join(',') + ') values (' + k.map((_, i) => '$' + (i + 1)).join(',') + ') on conflict (' + (d.tabela === 'sk_chaves' ? 'nome' : 'id') + ') do update set ' + k.filter((x) => x !== 'id' && x !== 'nome').map((x) => x + '=excluded.' + x).join(','), k.map((x) => d.linha[x])); }
  }
  // manda agora; se falhar, vai para a fila. Devolve o resultado ou null.
  async function mandar(op) { if (!ligado()) { porFila(op); return null; } try { return await aplicar(op); } catch (e) { porFila(op); console.warn('banco:', e); return null; } }
  let esvaziando = false;
  async function esvaziar() {
    if (esvaziando || !ligado()) return 0; esvaziando = true; let n = 0;
    try { let f = fila(); while (f.length) { await aplicar(f[0]); f = fila(); f.shift(); J.pref.set('bd:fila', f); n++; } }
    catch (e) { console.warn('fila do banco parou:', e); } finally { esvaziando = false; }
    return n;
  }

  // ── clientes: acha ou cria (no aparelho E no banco) ──
  const NAO_CLIENTE = /INSTITUTO NACIONAL|\bINSS\b|\bUNI[AÃ]O\b|ESTADO D[EOA]|MUNIC[IÍ]PIO|PREFEITURA|BANCO|\bS\.?\/?A\.?$|\bLTDA|EIRELI|MINIST[EÉ]RIO P|FAZENDA|CAIXA ECON|COMPANHIA|EMPRESA|SEGURADORA|CONSELHO|AUTARQUIA|FUNDA[CÇ][AÃ]O|ASSOCIA[CÇ][AÃ]O|COOPERATIVA|JUSTI[CÇ]A P[UÚ]BLICA|DEFENSORIA|\bME\b$/i;
  const normal = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  async function clientesLocais() { try { return (J.clientes && await J.clientes.todos()) || []; } catch (e) { return []; } }
  async function acharCliente(num, nomeSugerido, partes, advs) {
    const l = await clientesLocais();
    let c = l.find((x) => String(x.processos || '').split(/\n|,|;/).some((p) => so(p) === num));
    if (c) return c;
    let nome = nomeSugerido || '';
    if (!nome && J.pref.get('bd:criarClientes', true)) {
      const adv = new Set((advs || []).map((a) => normal(a.nome)));
      const ok = (partes || []).filter((p) => p.nome && !NAO_CLIENTE.test(p.nome) && !adv.has(normal(p.nome)));
      const p = ok.find((x) => /ativo/i.test(x.polo)) || ok[0]; nome = p ? p.nome : '';
    }
    if (!nome) return null;
    c = l.find((x) => normal(x.nome) === normal(nome));
    const quando = new Date().toLocaleDateString('pt-BR');
    if (c) { c.processos = [String(c.processos || '').trim(), masc(num)].filter(Boolean).join('\n'); }
    else c = { nome: nome.replace(/\s+/g, ' ').trim(), nacionalidade: 'brasileiro(a)', processos: masc(num), origem: 'robo', confirmar: true, obs: '🤖 Criado pelo robô em ' + quando + ' a partir de uma publicação. Confira se é mesmo seu cliente.' };
    try { c = await J.clientes.guardar(c); } catch (e) { console.warn(e); } // o guardar já avisa o banco (evento "cliente")
    c._novo = !l.some((x) => x.id === c.id);
    return c;
  }

  // ── 🤖 DJEN: cada publicação → processo + movimento + publicação + cliente ──
  async function djen(lista) {
    let procs = 0, clis = 0, pubs = 0;
    for (const c of lista || []) {
      const num = so(c.processo); if (num.length < 15) continue;
      let cli = null; try { cli = await acharCliente(num, c.cliente, c.partes, c.advs); } catch (e) {}
      if (cli && cli._novo) clis++;
      const sv = c.sessao || null;
      await mandar({ t: 'proc', d: { numero: num, cliente_id: cli ? cli.id : '', tribunal: c.tribunal, classe: c.classe, orgao: c.orgao, partes: (c.partes || []).map((p) => p.nome + (p.polo ? ' (' + p.polo + ')' : '')).join('; '), ultima_mov: c.data || '', ultima_mov_nome: (c.tipo || 'Publicação') + (c.tipoDoc ? ' — ' + c.tipoDoc : ''), fonte: 'djen' } });
      procs++;
      await mandar({ t: 'movs', d: [{ p: num, d: c.data || '', n: 'DJEN: ' + (c.tipo || 'publicação') + (c.tipoDoc ? ' — ' + c.tipoDoc : ''), c: String(c.texto || '').slice(0, 500), f: 'djen' }] });
      const r = await mandar({ t: 'pub', d: { id: String(c.hash || c.id || (num + ':' + c.data + ':' + (c.tipo || ''))), processo: num, data: c.data, tribunal: c.tribunal, tipo: c.tipo, orgao: c.orgao, classe: c.classe, texto: c.texto, link: c.link, partes: (c.partes || []).map((p) => p.nome).join('; '), sessao_inicio: sv ? sv.inicio : '', sessao_fim: sv ? sv.fim : '', cliente_id: cli ? cli.id : '' } });
      if (r && r.length) pubs++;
    }
    pintarResumo();
    const onde = ligado() ? 'no banco' : 'na fila (vai para o banco quando conectar)';
    return { procs, clis, pubs, msg: '🗄 ' + procs + ' processo(s) ' + onde + (ligado() ? ', ' + pubs + ' publicação(ões) nova(s)' : '') + (clis ? ', ' + clis + ' cliente(s) novo(s) em 👥 Clientes (confira)' : '') + '.' };
  }

  // ── 🔎 DataJud: processo + todos os movimentos (só entram os novos) ──
  async function datajud(r) {
    if (!r || !r.hits) return null;
    let novos = 0, total = 0;
    for (const h of r.hits) {
      const s = h._source || {}; const num = so(s.numeroProcesso || r.d); if (!num) continue;
      const movs = (s.movimentos || []).map((m) => ({ p: num, d: String(m.dataHora || ''), n: String(m.nome || ''), c: (m.complementosTabelados || []).map((c) => (c.descricao || c.nome || '') + (c.valor != null ? ': ' + c.valor : '')).join(' · '), f: 'datajud' }));
      const ult = movs.slice().sort((a, b) => b.d.localeCompare(a.d))[0];
      let cli = null; try { cli = await acharCliente(num, '', [], []); } catch (e) {}
      await mandar({ t: 'proc', d: { numero: num, cliente_id: cli ? cli.id : '', tribunal: s.tribunal || (r.t && r.t.nome) || '', classe: s.classe && s.classe.nome, orgao: s.orgaoJulgador && s.orgaoJulgador.nome, assuntos: (s.assuntos || []).map((a) => a.nome || (Array.isArray(a) ? a.map((x) => x.nome).join(' / ') : '')).join('; '), ultima_mov: ult ? ult.d : '', ultima_mov_nome: ult ? ult.n : '', fonte: 'datajud', dados: { grau: s.grau, ajuizamento: s.dataAjuizamento } } });
      total += movs.length;
      for (let i = 0; i < movs.length; i += 200) { const x = await mandar({ t: 'movs', d: movs.slice(i, i + 200) }); if (x) novos += x.length; }
    }
    pintarResumo();
    return { novos, total, msg: ligado() ? '🗄 Banco: ' + novos + ' movimento(s) novo(s) gravado(s) (de ' + total + ').' : '🗄 Guardado na fila: vai para o banco quando você conectar o Neon em 🗄 Meus dados.' };
  }

  // ── 🔐 chaves trancadas com senha ──
  const b64 = (u) => btoa(String.fromCharCode(...new Uint8Array(u)));
  const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function chaveDe(senha, sal) { const b = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: sal, iterations: 200000, hash: 'SHA-256' }, b, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
  async function trancar(obj, senha) { const sal = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)); const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await chaveDe(senha, sal), new TextEncoder().encode(JSON.stringify(obj))); return JSON.stringify({ v: 1, sal: b64(sal), iv: b64(iv), c: b64(c) }); }
  async function abrirCofre(txt, senha) { const o = JSON.parse(txt); const p = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(o.iv) }, await chaveDe(senha, deB64(o.sal)), deB64(o.c)); return JSON.parse(new TextDecoder().decode(p)); }

  // ── mapa do banco (para a IA e para copiar) ──
  async function mapa() {
    let t = '-- Banco do SK Jurídico (PostgreSQL / Neon). Tabelas:\n';
    for (const [n, [exp, cols]] of Object.entries(TAB)) if (n !== 'sk_chaves') t += '\n-- ' + n + ': ' + exp + '\n' + n + ' (' + cols.replace(/ (default|primary key|not null|unique)[^,]*/g, '') + ')\n';
    try { const r = await q('select relname as tabela, n_live_tup as qtd from pg_stat_user_tables where relname like $1', ['sk_%']); t += '\n-- linhas (aprox.): ' + r.map((x) => x.tabela + '=' + x.qtd).join(', ') + '\n'; } catch (e) {}
    return t;
  }
  const soLeitura = (s) => { s = String(s || '').trim().replace(/;\s*$/, ''); if (!/^(select|with)\b/i.test(s) || /;/.test(s) || /\b(insert|update|delete|drop|alter|create|grant|truncate|copy|sk_chaves)\b/i.test(s)) return null; return /\blimit\s+\d+/i.test(s) ? s : s + ' limit 200'; };
  function tabela(l) {
    if (!l || !l.length) return '<p class="peq mut">Nada encontrado.</p>';
    const k = Object.keys(l[0]);
    return '<div style="overflow-x:auto;overflow-y:visible;border:1px solid var(--linha);border-radius:8px"><table style="border-collapse:collapse;font-size:13px;width:100%"><thead><tr>' + k.map((x) => '<th style="text-align:left;padding:6px;border-bottom:1px solid var(--linha);white-space:nowrap;background:var(--papel)">' + E(x) + '</th>').join('') + '</tr></thead><tbody>' +
      l.map((r) => '<tr>' + k.map((x) => { let v = r[x]; if (v && typeof v === 'object') v = JSON.stringify(v); v = String(v == null ? '' : v); return '<td style="padding:6px;border-bottom:1px solid var(--linha);vertical-align:top;' + (v.length < 45 ? 'white-space:nowrap' : 'min-width:220px;max-width:360px;overflow-wrap:anywhere') + '">' + E(v.length > 300 ? v.slice(0, 300) + '…' : v) + '</td>'; }).join('') + '</tr>').join('') + '</tbody></table></div><p class="peq mut">' + l.length + ' linha(s)</p>';
  }

  // ── a tela 🗄 Meus dados ──
  let painel = null;
  async function pintarResumo() {
    const el = painel && painel.querySelector('#bd-resumo'); if (!el) return;
    const f = fila().length;
    if (!ligado()) { el.innerHTML = '<p>⚪ Banco ainda não conectado.' + (f ? ' <b>' + f + '</b> coisa(s) esperando na fila.' : '') + '</p>'; return; }
    el.innerHTML = '<p>⏳ Contando…</p>';
    try {
      const r = await q("select 'sk_clientes' as tabela, count(*)::int as qtd from sk_clientes where not apagado union all select 'sk_processos', count(*)::int from sk_processos union all select 'sk_movimentos', count(*)::int from sk_movimentos union all select 'sk_publicacoes', count(*)::int from sk_publicacoes union all select 'sk_ementas', count(*)::int from sk_ementas union all select 'sk_links', count(*)::int from sk_links union all select 'sk_codigos', count(*)::int from sk_codigos union all select 'sk_memorias', count(*)::int from sk_memorias union all select 'sk_chaves', count(*)::int from sk_chaves");
      const NOME = { sk_clientes: '👥 Clientes', sk_processos: '⚖️ Processos', sk_movimentos: '📜 Movimentos', sk_publicacoes: '📰 Publicações', sk_ementas: '📚 Ementas', sk_links: '🔗 Links', sk_codigos: '🧪 Códigos', sk_memorias: '🧠 Memórias', sk_chaves: '🔐 Chaves' };
      el.innerHTML = '<p>✅ Conectado ao Neon.' + (f ? ' ⏳ ' + f + ' na fila.' : '') + '</p><div class="linha" style="flex-wrap:wrap">' + r.map((x) => '<button class="bt" data-ver="' + x.tabela + '">' + NOME[x.tabela] + ' <b>' + x.qtd + '</b></button>').join('') + '</div>';
    } catch (e) { el.innerHTML = '<p class="peq">⚠ ' + E(e.message) + '</p>'; }
  }
  const VER = {
    sk_clientes: 'select nome, cpf, telefone, processos, origem, case when confirmar then \'⚠ conferir\' else \'\' end as conferir, atualizado from sk_clientes where not apagado order by atualizado desc limit 100',
    sk_processos: 'select numero_fmt as processo, (select nome from sk_clientes c where c.id = p.cliente_id) as cliente, tribunal, classe, ultima_mov, ultima_mov_nome from sk_processos p order by ultima_mov desc nulls last limit 100',
    sk_movimentos: 'select processo, data_hora, nome, fonte from sk_movimentos order by data_hora desc limit 100',
    sk_publicacoes: 'select data, processo, tribunal, tipo, sessao_inicio, sessao_fim, link from sk_publicacoes order by data desc limit 100',
  };
  function montar(el) {
    painel = el;
    el.innerHTML =
      '<div class="cartao"><h2>🗄 Meus dados</h2><p class="peq mut">Banco de verdade no <b>Neon</b>, uma tabela para cada coisa. O 🤖 robô (DJEN e DataJud) grava aqui sozinho: cria o processo, os movimentos e o cliente.</p><div id="bd-resumo"></div><div id="bd-ver"></div></div>' +
      '<details class="cartao" id="bd-con"><summary><b>🔌 Conectar o banco</b></summary>' +
      '<ol class="peq"><li>Entre no <b>neon.tech</b> e abra o projeto.</li><li>Toque em <b>Connect</b> e copie o endereço que começa com <b>postgresql://</b>.</li><li>Cole abaixo e toque em <b>🔌 Conectar</b>. O app cria as tabelas sozinho.</li></ol>' +
      '<p class="peq">🛡 Esse endereço tem a senha do banco: fica <b>só neste aparelho</b>. <b>Nunca cole no chat.</b></p>' +
      '<input id="bd-conn" type="password" autocomplete="off" placeholder="postgresql://…neon.tech/neondb?sslmode=require">' +
      '<div class="linha" style="margin-top:6px"><button class="bt forte" id="bd-ligar">🔌 Conectar e criar tabelas</button><button class="bt" id="bd-usar-nuvem">Usar o mesmo da ☁️ Nuvem</button><button class="bt" id="bd-sair">🚪 Desconectar</button></div>' +
      '<label class="peq" style="display:block;margin-top:8px"><input type="checkbox" id="bd-criar"> 🤖 O robô cria cliente sozinho (marca "⚠ conferir")</label>' +
      '<div class="linha" style="margin-top:6px"><button class="bt" id="bd-clientes">⬆ Mandar os clientes deste aparelho</button><button class="bt" id="bd-fila">⏩ Mandar a fila agora</button></div><p class="peq" id="bd-st"></p></details>' +
      '<div class="cartao"><h2>⚖️ Um processo</h2><div class="linha"><input id="bd-num" class="cresce" placeholder="Número do processo"><button class="bt forte" id="bd-proc">🔎 Ver tudo dele</button></div><div id="bd-proc-res"></div></div>' +
      '<div class="cartao"><h2>🤖 Perguntar aos dados</h2><p class="peq mut">Ex.: "quais processos tiveram movimento esta semana?", "clientes sem CPF", "publicações com julgamento virtual". A IA só LÊ, nunca muda nada. As chaves não entram.</p>' +
      '<textarea id="bd-perg" style="min-height:70px" placeholder="O que você quer saber?"></textarea><div class="linha" style="margin-top:6px"><button class="bt forte" id="bd-perguntar">🤖 Perguntar</button><button class="bt" id="bd-mapa">📋 Copiar o mapa do banco (para outra IA)</button></div><div id="bd-resp"></div>' +
      '<details style="margin-top:8px"><summary class="peq">🧑‍💻 Escrever a consulta eu mesmo (só leitura)</summary><textarea id="bd-sql" style="min-height:70px;font-family:monospace">select * from sk_processos order by atualizado desc limit 20</textarea><button class="bt" id="bd-rodar">▶ Rodar</button><div id="bd-sql-res"></div></details></div>' +
      '<details class="cartao"><summary><b>🔐 Chaves da Config no banco (trancadas)</b></summary><p class="peq mut">Guarda as chaves de IA da ⚙️ Config no banco, <b>trancadas com uma senha sua</b>. Em outro aparelho: conecte o banco, digite a mesma senha e toque em ⬇ Trazer. Sem a senha, ninguém lê (nem o Neon). Se esquecer a senha, não tem como abrir.</p>' +
      '<input id="bd-senha" type="password" autocomplete="new-password" placeholder="Senha do cofre (mínimo 8 letras)"><div class="linha" style="margin-top:6px"><button class="bt forte" id="bd-ch-subir">⬆ Guardar minhas chaves</button><button class="bt" id="bd-ch-descer">⬇ Trazer as chaves</button></div><p class="peq" id="bd-ch-st"></p></details>';
    const st = (t) => { $('#bd-st').textContent = t; };
    $('#bd-criar').checked = J.pref.get('bd:criarClientes', true);
    $('#bd-criar').onchange = (e) => J.pref.set('bd:criarClientes', e.target.checked);
    if (!ligado()) $('#bd-con').open = true;
    el.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      try {
        if (b.dataset.ver) { $('#bd-ver').innerHTML = '<p>⏳</p>'; $('#bd-ver').innerHTML = '<h3>' + E(b.textContent) + '</h3>' + tabela(await q(VER[b.dataset.ver] || ('select * from ' + b.dataset.ver + ' order by 1 desc limit 100'))); return; }
        if (b.id === 'bd-ligar' || b.id === 'bd-usar-nuvem') {
          const c = b.id === 'bd-ligar' ? $('#bd-conn').value.trim() : (J.nuvem && J.nuvem.neonConn ? J.nuvem.neonConn() : '');
          if (!/^postgres(ql)?:\/\//i.test(c)) return st(b.id === 'bd-ligar' ? 'Cole o endereço que começa com postgresql://' : 'A ☁️ Nuvem não tem Neon conectado. Cole o endereço acima.');
          st('⏳ Conectando e criando as tabelas…'); J.pref.set('bd:neon', c); J.pref.set('bd:ok', false);
          try { await criarTabelas(); } catch (er) { J.pref.set('bd:neon', ''); throw er; }
          J.pref.set('bd:ok', true); $('#bd-conn').value = '';
          const n = await esvaziar(); st('✅ Conectado. Tabelas prontas.' + (n ? ' ' + n + ' coisa(s) da fila enviadas.' : '')); J.aviso('🗄 Banco conectado.', 'ok'); pintarResumo(); return;
        }
        if (b.id === 'bd-sair') { J.pref.set('bd:ok', false); J.pref.set('bd:neon', ''); st('Desconectado. Nada foi apagado no Neon.'); pintarResumo(); return; }
        if (b.id === 'bd-fila') { const n = await esvaziar(); st(ligado() ? '✅ ' + n + ' enviada(s). Faltam ' + fila().length + '.' : 'Conecte o banco primeiro.'); pintarResumo(); return; }
        if (b.id === 'bd-clientes') { const l = await clientesLocais(); for (const c of l) await mandar({ t: 'cliente', d: c }); st('⬆ ' + l.length + ' cliente(s) ' + (ligado() ? 'no banco.' : 'na fila.')); pintarResumo(); return; }
        if (b.id === 'bd-proc') {
          const n = so($('#bd-num').value); if (n.length < 15) return J.aviso('Número incompleto.', 'erro');
          const [p, m, pb] = await Promise.all([q('select p.numero_fmt as processo, c.nome as cliente, p.tribunal, p.classe, p.orgao, p.assuntos, p.partes from sk_processos p left join sk_clientes c on c.id = p.cliente_id where p.numero = $1', [n]), q('select data_hora, nome, fonte, complemento from sk_movimentos where processo = $1 order by data_hora desc limit 300', [n]), q('select data, tipo, sessao_inicio, sessao_fim, link from sk_publicacoes where processo = $1 order by data desc', [n])]);
          $('#bd-proc-res').innerHTML = tabela(p) + '<h3>📜 Movimentos</h3>' + tabela(m) + '<h3>📰 Publicações</h3>' + tabela(pb); return;
        }
        if (b.id === 'bd-mapa') { await J.copiar(await mapa()); J.aviso('📋 Mapa do banco copiado (sem chaves). Cole na IA que quiser.', 'ok'); return; }
        if (b.id === 'bd-rodar') { const s = soLeitura($('#bd-sql').value); if (!s) return J.aviso('Aqui só consulta de leitura (select), uma por vez, e sem a tabela de chaves.', 'erro'); $('#bd-sql-res').innerHTML = tabela(await q(s)); return; }
        if (b.id === 'bd-perguntar') {
          const perg = $('#bd-perg').value.trim(); if (!perg) return;
          const out = $('#bd-resp'); out.innerHTML = '<p>⏳ A IA está montando a consulta…</p>';
          const m = await mapa();
          let s = await J.ia.gerar({ sistema: 'Você escreve UMA consulta PostgreSQL de leitura (SELECT) para responder a pergunta, usando só as tabelas abaixo. Responda SÓ com o SQL, sem explicação, sem ```. Datas estão em texto ISO (AAAA-MM-DD...). Hoje é ' + new Date().toISOString().slice(0, 10) + '. Nunca use sk_chaves.\n\n' + m, mensagens: [{ role: 'user', content: perg }] });
          s = soLeitura(String(s).replace(/```(sql)?/gi, '').trim());
          if (!s) { out.innerHTML = '<p>⚠ A IA não devolveu uma consulta de leitura válida. Tente perguntar de outro jeito.</p>'; return; }
          const l = await q(s);
          out.innerHTML = '<details><summary class="peq">Consulta usada</summary><pre style="white-space:pre-wrap">' + E(s) + '</pre></details>' + tabela(l) + '<p id="bd-expl">⏳ Explicando…</p>';
          const ex = await J.ia.gerar({ sistema: 'Responda em português simples, curto, usando SOMENTE as linhas abaixo (resultado real do banco). Não invente nada que não esteja nelas. Se estiver vazio, diga que não achou.', mensagens: [{ role: 'user', content: 'Pergunta: ' + perg + '\n\nLinhas (JSON):\n' + JSON.stringify(l.slice(0, 80)).slice(0, 12000) }] });
          $('#bd-expl').textContent = String(ex).trim(); return;
        }
        if (b.id === 'bd-ch-subir' || b.id === 'bd-ch-descer') {
          const senha = $('#bd-senha').value; const cs = (t) => { $('#bd-ch-st').textContent = t; };
          if (senha.length < 8) return cs('A senha precisa de pelo menos 8 letras.');
          if (!ligado()) return cs('Conecte o banco primeiro (🔌 Conectar o banco).');
          if (b.id === 'bd-ch-subir') { await aplicar({ t: 'item', d: { tabela: 'sk_chaves', linha: { nome: 'config-ia', cofre: await trancar(J.ia.cfg(), senha) } } }); cs('🔐 Chaves guardadas trancadas no banco.'); }
          else { const r = await q("select cofre from sk_chaves where nome = 'config-ia'"); if (!r.length) return cs('Não tem chaves guardadas no banco ainda.'); let o; try { o = await abrirCofre(r[0].cofre, senha); } catch (er) { return cs('🔒 Senha errada (ou o cofre foi feito com outra senha).'); } J.ia.salvar(Object.assign({}, J.ia.cfg(), o)); cs('✅ Chaves trazidas para este aparelho.'); }
          $('#bd-senha').value = ''; pintarResumo(); return;
        }
      } catch (er) { J.aviso('🗄 ' + er.message, 'erro'); st('⚠ ' + er.message); }
    };
    pintarResumo();
  }

  // quando um cliente é salvo/apagado no 👥 Clientes, o banco acompanha
  J.on('cliente', (c) => { mandar({ t: 'cliente', d: c }).then(() => pintarResumo()); });
  J.on('aba', (n) => { if (n === 'dados') pintarResumo(); });
  J.on('cliente-apagado', (c) => { if (c) mandar({ t: 'cliente', d: Object.assign({}, c, { apagado: true }) }); });
  // salvar no banco a partir de outras partes (chat: links, códigos, memórias)
  async function guardarItem(tabela, linha) { if (!TAB[tabela] || tabela === 'sk_chaves') throw new Error('Tabela desconhecida'); linha = Object.assign({ id: J.uid() }, linha); await mandar({ t: 'item', d: { tabela, linha } }); return linha; }
  setTimeout(() => { esvaziar(); }, 4000);
  addEventListener('online', () => esvaziar());

  J.bd = { djen, datajud, guardarItem, q, ligado, esvaziar, mapa, TAB };
  J.registrar({ aba: 'dados', montar });
})(window.J);
