# IptvPlayElectrom — app Android

App Android autossuficiente do IptvPlayElectrom. O APK reutiliza o build do WebPlayer,
embute o frontend em `assets/www` e inicia um servidor HTTP local (somente `127.0.0.1`) com o
mesmo contrato do `api.php`: catálogo VeloTv, repasse Xtream e proxy de HLS. Não precisa de PHP,
Node.js ou servidor externo no aparelho.

## Artefato

- `dist/IPTV Electrom 0.1.0.apk` — release assinado, `versionCode 1`, `versionName 0.1.0`.
- Pacote: `com.iptvelectrom.app`.
- `minSdk 26` (Android 8.0) e `targetSdk 35` (Android 15).
- Assinatura: APK Signature Scheme v2, RSA 4096, certificado próprio. Não é publicado na Play Store.
- Tamanho: 406.457 bytes (aproximadamente 406 KB).
- SHA-256 desta entrega: `6F375940936694B3AE22B518C5ACE57502C75D5945A1B6B46B26ABB4D2E723B3`.
- Build atual (29/12/2026 00:02): inclui a correção de navegação D-pad com os buscadores no modo TV;
  o build imediatamente anterior (404.645 bytes) é o dos testes de 5 cards no MuMu e no HY320.
- No GitHub o asset publicado é `IptvPlayElectrom-0.1.0.apk` (mesmo conteúdo deste build); o arquivo
  local em `dist/` mantém o nome interno `IPTV Electrom 0.1.0.apk`.

Instale transmitindo o arquivo para o aparelho ou use:

```powershell
adb install -r "dist\IPTV Electrom 0.1.0.apk"
```

Em Android 8+ o WebView é atualizado pelo Google Play/Android System WebView. O teste foi feito
com os WebViews Chromium 110 (MuMu 12, Android 12) e Chromium 131.0.6778.200 (HY320, Android 13).
WebViews muito antigos podem não suportar os recursos JavaScript usados pelo build do WebPlayer.

## Arquitetura

```text
WebView (http://127.0.0.1:39080)
  ├─ /, /index.html, /assets/...  → assets/www do APK
  └─ /api.php?a=config|api|proxy|veloplay
        ├─ VeloTv (https://fastcdn.bond)   → catálogo normalizado + cache
        ├─ Xtream (player_api.php do usuário) → repasse JSON bruto
        └─ proxy HLS                     → reescrita, Range e cache-buster
```

- `MainActivity`: tela, WebView, permissões de mídia, fullscreen, insets/IME, ciclo de vida do
  servidor e modo TV (foco nativo do WebView, D-pad, Menu/mídia e injeção do script de suporte).
- `LocalServer`: servidor HTTP loopback, arquivos estáticos, rotas `a=config`, `a=api`,
  `a=proxy` e `a=veloplay`, e pré-aquecimento do CDN de VOD no modo TV.
- `VeloService`: registro de aparelho convidado, login JWT, catálogos `stella`/`mar`,
  séries, `playinfo`, cache de 5 minutos em memória e arquivo, com fallback para a última cópia.
- `Http`: cliente HTTP(S) em `HttpURLConnection`, com redirecionamentos manuais, `Range` e streaming.
  Em hosts dual-stack tenta IPv4 primeiro (o HY320 anuncia IPv6 global inválido e sem rota),
  preservando `Host`, SNI e a verificação do certificado pelo domínio original; se a conexão IPv4
  falhar, repete pelo hostname. O `Response.url` continua sendo a URL lógica com o domínio, para
  que playlists HLS relativas permaneçam no domínio.
- `assets/www/iptv-tv.js`: script injetado somente no modo TV; aplica foco automático em conteúdo,
  abas e detalhes, aro de foco visível no projetor, mantém os buscadores no D-pad e implementa as
  regras de navegação descritas em “Modo TV e controle remoto”.
- `assets/www/iptv-compact.css`: CSS compacto do APK; a `MainActivity` só o injeta em aparelhos com
  toque (fora do modo TV). O WebPlayer web e o app desktop não carregam esse arquivo.
- `AndroidAssetSource`/`FileAssetSource`: leitura dos assets do APK e do harness JVM.
- `Api30`: chamadas de Android 11+ (edge-to-edge, IME e barras do sistema) isoladas para manter
  compatibilidade com API 26–29.
- `dev/DevServer.java`: sobe o mesmo backend no JVM para desenvolvimento; não entra no APK.

## Contrato do servidor local

O servidor responde na mesma origem carregada pela WebView, portanto o frontend não precisou ser
alterado para o APK:

- `GET /api.php?a=config` → `{"ok":true,"data":{"proxyStreams":true,"version":"0.1.0"}}`.
- `POST /api.php?a=api` com `{ server, username, password, action?, params? }`: monta
  `<server>/player_api.php?...` e devolve o JSON bruto do Xtream, sem bufferizar a resposta.
- `POST /api.php?a=veloplay` com `live`, `vod`, `vod_info`, `vod_url`, `series_info` ou
  `series_url`: mesmas formas do `WebPlayer/public/api.php`.
- `GET /api.php?a=proxy&u=<base64url>`: transmite playlists/segmentos/chaves e aceita `Range`.

## Comportamento do proxy

- Playlists `.m3u8`/`.m3u` são baixadas e reescritas linha a linha. Linhas de segmento e
  atributos `URI="..."` (chaves, áudio, variantes) passam a apontar para o proxy local.
- O proxy preserva `Content-Range`, `Accept-Ranges` e `Content-Length`, e responde `206` quando o
  CDN responde `206`. O VOD real foi validado com `Range: bytes=0-1023`.
- Manifestos upstream **sem query string** recebem um `_cb` novo a cada requisição. Isso evita que
  CDNs com cache longo devolvam a mesma janela ao vivo (o CDN do VeloTv usa 4 h de cache).
- URLs assinadas, que já têm query string (por exemplo `?verify=...`), não são alteradas.
- A URL lógica do `Response` mantém o domínio mesmo quando a conexão física é feita pelo IPv4.
  Assim, segmentos relativos do HLS continuam sendo reescritos para `cdncore.shop`, nunca para o IP.
- O frontend continua aplicando seu próprio cache-buster nos canais VeloTv ao vivo, que vão
  direto ao CDN `lm.edgecdn.cfd`. O proxy cobre o caminho Xtream.

## Porta, `localStorage` e cookie

- O servidor tenta as portas `39080` a `39099` e, se todas estiverem ocupadas, usa uma porta
  efêmera. A porta fixa é o que mantém a origem `http://127.0.0.1:39080` estável para o
  `localStorage` do WebView — é nele que ficam a sessão VeloTv e o "Lembrar-me" do Xtream.
- Em um aparelho normal, só o próprio app está rodando, então a porta 39080 fica livre entre
  reinícios. A sessão VeloTv foi confirmada persistindo após `am force-stop` e nova abertura.
- A cada início é gerado um cookie de sessão de 128 bits (`iptv_session`), instalado no
  `CookieManager` do WebView com `HttpOnly` e `SameSite=Strict`. Todas as rotas de `/api.php`
  exigem esse cookie; a página estática não exige.
- O bind é exclusivamente em `127.0.0.1`. Sem o cookie, outro app ou um site aberto no navegador
  não consegue usar o proxy nem consultar a API local.
- Tokens e credenciais Xtream não são gravados pelo backend. O cache de catálogo do VeloTv não
  contém token nem credenciais de convidado.
- **Não mantenha debug e release instalados ao mesmo tempo no mesmo aparelho durante testes:** os
  dois disputam a porta `39080` e o Android pode encerrar o processo em segundo plano. Quando a
  origem muda de porta, o `localStorage` parece “perder” a sessão; é um artefato de teste, não do
  uso normal com uma única instância.

## WebView

- JavaScript, DOM Storage, banco e reprodução de mídia sem gesto estão habilitados.
- `usesCleartextTraffic` está ligado no manifesto para o servidor local e para Xtream em HTTP;
  prefira sempre um servidor Xtream HTTPS.
- Fullscreen HTML5 é tratado em `WebChromeClient.onShowCustomView`/`onHideCustomView`.
- Em Android 11+ o app usa edge-to-edge, oculta as barras do sistema e aplica o inset do teclado
  na raiz para não cobrir o formulário de login. Em Android 8–10 usa as flags clássicas de
  imersão.
- O botão Voltar: sai do fullscreen nativo, volta no histórico se houver, fecha o overlay do
  player/menu do usuário, sai do fullscreen por CSS e, caso contrário, sai do app.
- No Android WebView, o botão de tela cheia do player usa um fallback por CSS
  (`player.is-pseudo-fullscreen`): o `MediaPlayer` compartilhado com o WebPlayer expande o player
  para a viewport e mantém os controles. Isso foi necessário porque o WebView do MuMu
  (Chromium 110) chamou `onShowCustomView` com um `FrameLayout` da página inteira e não aplicou a
  Fullscreen API ao elemento. Em Electron/navegadores desktop a API nativa continua sendo usada.
- O build de **debug** (`com.iptvelectrom.app.debug`) habilita o remote debugging do WebView. O
  build de **release** não habilita.

### Modo TV e controle remoto

Ativado quando o aparelho tem `FEATURE_LEANBACK` ou não tem touchscreen (é o caso do HY320). Em
celulares/tablets com toque o comportamento original é mantido.

- A `WebView` é focável e recebe foco nativo; o Chromium trata o D-pad/OK como navegação de
  teclado. O script `iptv-tv.js` foca automaticamente o primeiro canal/pôster, evita que o foco
  fique preso na aba e leva o foco para “Assistir” no detalhe (esperando o botão habilitar) e para
  play/pause no overlay.
- Os buscadores continuam na ordem do D-pad. Ao receber o foco ficam somente-leitura, para o teclado
  virtual não abrir sozinho; **OK** liga a edição e abre o teclado. Fora de edição as setas saem do
  campo na hora; durante a edição as setas horizontais movem o cursor e só saem nas bordas.
  Cima/Baixo saem do campo, e Back fecha o teclado sem sair do app.
- Regras do D-pad no Ao vivo (o restante segue a navegação espacial nativa do WebView):
  - chevron de categorias (`<`): Direita → busca de categorias → busca de canais → chevron de
    canais (`>`); Baixo → “Todos os canais”; Cima → aba ativa. O título “CANAIS” não é focável.
  - categorias recolhidas (rail `>`): Direita → busca de canais.
  - chevron de canais (`>`): Direita → Atualizar; Baixo → primeiro canal; Esquerda → busca de
    canais; Cima → aba ativa.
  - busca de canais: Baixo → primeiro canal; Esquerda → busca de categorias (ou chevron de
    categorias, se a lateral estiver recolhida); Direita → chevron de canais; Cima → aba ativa.
  - busca de categorias: Baixo → “Todos os canais”; Direita → busca de canais; Esquerda → chevron
    de categorias; Cima → aba ativa.
  - linha de canal: Cima → busca de canais; linha de categoria: Cima → busca de categorias (ou
    chevron). As demais direções continuam nativas.
  - Atualizar: Cima/Esquerda → chevron de canais; Baixo → primeiro canal.
  - Ao recolher/expandir um painel, o foco permanece no chevron (inclusive quando o React
    reaproveita o mesmo botão ou quando o painel vira rail).
- Em Filmes/Séries os buscadores (lateral e barra de ferramentas) também participam do D-pad: Cima
  do primeiro pôster/categoria → busca; Cima da busca → aba ativa; Baixo → grade/lista; setas
  laterais → elemento mais próximo na direção (em Filmes, Direita da busca cai em um pôster à
  direita, não em Atualizar).
- O botão `tv-playpause` aparece no cabeçalho do player somente em WebView Android. `Menu`,
  `MediaPlayPause`, `MediaPlay` e `MediaPause` são interceptados nativamente e pausam/retomam o
  `<video>` atual, com Toast em português. Voltar fecha primeiro o overlay do player, o menu ou o
  detalhe de filme/série antes de sair do app.
- O aro de foco (`.tv-focus-ring`) usa a cor de destaque e foi mantido visível também durante o
  fullscreen CSS do WebView. A navegação por D-pad, o play/pause e a tela cheia foram validados no
  projetor com capturas de tela.

### Layout compacto do APK

- Em celulares/tablets (fora do modo TV), a `MainActivity` injeta `/iptv-compact.css` em
  `onPageCommitVisible` e `onPageFinished`. O arquivo é um asset Android e reduz topbar, rodapé,
  cabeçalhos, abas, categorias, canais, busca, player e EPG. O WebPlayer web e o desktop não o
  carregam; o modo TV do HY320 mantém os tamanhos e o foco por D-pad, mas recebe a regra de
  5 cards por linha em Filmes/Séries. Essa regra de TV ainda não foi testada no HY320.
- A grade de Filmes/Séries do APK exibe 5 cards por linha. No layout compacto isso vem do
  `/iptv-compact.css`; no modo TV, de `html.iptv-tv-mode .poster-grid-rows` no CSS do WebPlayer.
  O `PosterGrid` foi ajustado para remedir as colunas quando o layout muda ou a janela é redimensionada.
- A lista de categorias do WebPlayer passou de `justify-content: safe center` para `flex-start`.
  No Chromium 110 do MuMu, `safe center` deixava o primeiro item 542 px acima da área visível,
  escondendo “Todos os canais” e as primeiras categorias. Era a causa real do “não carregou todos
  os canais”, embora os 551 já estivessem carregados no app.

## Rede e desempenho no Android

- **IPv4 preferencial em hosts dual-stack.** O HY320 anuncia endereços IPv6 globais inválidos e
  sem rota; o `HttpURLConnection` tentava cada IPv6 com timeout de 15 s antes de usar IPv4. A
  primeira conexão ao `cdncore.shop` levava ~31,6 s e a segunda, no mesmo processo, ~0,47 s. O
  `Http` agora tenta IPv4 quando o host tem IPv4 e IPv6, mantendo `Host`, SNI e a verificação do
  certificado pelo domínio original, e cai para o hostname se a tentativa IPv4 falhar.
- **Pré-aquecimento do CDN de VOD.** No modo TV, o `LocalServer` faz um `GET https://cdncore.shop/`
  em segundo plano logo após iniciar e reforça ao abrir Filmes/Séries, com cooldown de 120 s
  (15 s após falha). O 404 é esperado: a requisição só aquece DNS/TLS/conexão. O primeiro
  aquecimento caiu de ~31,2 s para ~1,5 s; com o cache quente, o primeiro manifesto de filme
  respondeu em ~1 s.
- **Tempos no HY320 (debug):** abertura a frio ~2,5–6,3 s; primeiro canal ~7,2 s após OK; overlay de
  filme/série ~0,7–2,8 s; vídeo de filme/série pronto ~7,9–8,6 s com o CDN pré-aquecido. O
  catálogo VOD inicial ainda variou de ~4,9 s a ~21,6 s, dependendo da API `fastcdn.bond`; esse
  tempo é do provedor, não do player.
- Memória após VOD: PSS ~66,8 MB, RSS ~120,9 MB e ~300 MB disponíveis para o sistema.

## Compilar

Requisitos: JDK 17 ou superior (testado com JDK 21), Android SDK Platform 35, Build-Tools 35.0.0
e Node.js para recompilar o WebPlayer. Gradle é fornecido pelo wrapper. O build testado usou
AGP 8.9.2 e Gradle 8.14 em cache.

O Gradle copia `WebPlayer/dist/index.html`, `favicon.svg` e `assets/**` para os assets do APK;
os arquivos PHP não são embutidos. Se `index.html` não existir, o build falha com uma mensagem
explicando que é preciso compilar o WebPlayer antes.

```powershell
# 1. Atualize o frontend
cd WebPlayer
npm install
npm run build

# 2. Gere o APK
cd ..\android
$env:JAVA_HOME = '<caminho-do-jdk-21>'
$env:ANDROID_HOME = '<caminho-do-android-sdk>'
.\gradlew.bat assembleRelease
```

Saída: `android/app/build/outputs/apk/release/app-release.apk`.

O `lintVital` do release está desativado no Gradle para permitir o build offline sem o artefato
de lint. Quando as dependências de lint estiverem disponíveis, rode `gradlew lintDebug` para
uma análise estática adicional.

## Assinatura

O release usa `android/keystore.properties` e a chave em
`android/keystore/iptv-electrom-release.jks`. Ambos estão no `.gitignore` do projeto Android e
não devem ser publicados.

> **Guarde uma cópia de segurança desses dois arquivos.** Se a chave for perdida, não será
> possível publicar uma atualização que instale por cima da versão já instalada; será necessário
> desinstalar o app e usar uma chave nova. A senha está somente em `keystore.properties`.

O arquivo de propriedades tem este formato (a senha real não é documentada):

```properties
storeFile=keystore/iptv-electrom-release.jks
storePassword=<senha>
keyAlias=iptvelectrom
keyPassword=<senha>
```

Para uma chave nova (somente em instalações novas):

```powershell
keytool -genkeypair -v -keystore keystore/iptv-electrom-release.jks -storetype PKCS12 `
  -alias iptvelectrom -keyalg RSA -keysize 4096 -validity 10000 `
  -dname "CN=IPTV Electrom, OU=IPTV Electrom, O=IPTV Electrom, C=BR"
```

Sem `keystore.properties`, o Gradle gera um release **sem assinatura**; ele não é instalável e
não deve ser distribuído. O build nunca usa a chave de debug como fallback do release.

Para atualizar uma instalação existente, aumente `versionCode` (e `versionName`, se quiser) em
`app/build.gradle.kts`, recompile com o build do WebPlayer atualizado e assine com a mesma chave.

## Testes realizados

### MuMu Play 12 — entrega atual (Xtream completo + layout compacto + 5 cards + favoritos)

Ambiente: MuMu Player 12, Android 12 (API 32), x86_64, tela 540×960 (paisagem 960×540), WebView
Chromium 110.0.5481.154.

- **Causa do “não carregou todos os canais”**: no WebView 110, `justify-content: safe center` no
  `.category-list` (WebPlayer) colocava o primeiro item 542 px acima da área visível; “Todos os
  canais” e as primeiras categorias ficavam inalcançáveis, embora os 551 canais já estivessem
  carregados. O CSS passou a usar `flex-start`; o topo voltou a mostrar “Todos os canais” e as primeiras categorias,
  e a lista rolou normalmente.
- **Debug (ADB + CDP)**: 551 canais e 38 categorias no catálogo; `get_live_streams` respondeu 200
  com 184.269 bytes; toque real em “Todos os canais” mostrou 551 canais. Também foram medidos
  topbar 32 px, rodapé 22 px, linha de canal 36 px e item de categoria ~22,5 px, com ~13 categorias
  visíveis (antes ~8).
- **Release com login limpo no MuMu**: login Xtream digitado nos campos; uma categoria ativa com
  67 canais; “Todos os canais” acessível por toque real e com 551 canais; o canal selecionado
  reproduziu via proxy. O layout compacto foi aplicado automaticamente. Sem crash ou exceção.
- **Layout compacto**: `MainActivity` injeta `/iptv-compact.css` em aparelhos fora do modo TV
  (celulares/tablets); o modo TV mantém os tamanhos e o foco por D-pad. O CSS reduz topbar,
  rodapé, cabeçalhos, categorias, canais, busca, player e EPG.
- **5 cards por linha (build atual)**: instalado por cima no MuMu, com a sessão Xtream preservada;
  Filmes carregou 694 títulos e Séries 815, ambos com 5 cards por linha; a grade
  virtualizada continuou alinhada e não houve crash.
- **Favoritos (build atual)**: o APK foi instalado por cima no MuMu com a sessão Xtream
  preservada. Em Filmes, toque no coração do primeiro card deixou o coração preenchido e a barra
  lateral passou a mostrar “Favoritos 1”; toque em “Favoritos” mostrou “1 filme” e apenas aquele
  item. O detalhe do filme exibiu o botão “Favoritado” ativo. Depois de `am force-stop` e reabrir o
  app, Filmes → Favoritos continuou mostrando “1 filme” e o mesmo item, sem crash. Os favoritos
  ficam no `localStorage` do WebView, separados por fonte e por tipo
  (filmes/séries), nas chaves `iptv-electrom.web.favorites.v1.<fonte>.movies` e `...series`.
- **Coração e nota nos cards**: em Filmes/Séries, o coração fica no canto superior esquerdo do
  card (preenchido quando favoritado) e a nota com estrela (`★ 5`, `★ 4.6` etc.) no canto
  superior direito. O estado de favorito também aparece no botão do detalhe.
- **Favoritos de Séries no APK**: não foram retestados nesta build do APK; a independência entre
  filmes e séries e a persistência dos favoritos de Séries foram validadas no `/dist` do
  WebPlayer. O fluxo de toque em Favoritos (favoritar, filtrar, detalhe e persistência) foi
  validado no APK apenas em Filmes.
- Verificações: typecheck WebPlayer, build do WebPlayer, `assembleDebug`/`assembleRelease` e
  assinatura v2 do APK. O HY320 também foi atualizado e testado nesta versão (ver abaixo).

### HY320 — navegação D-pad com buscadores (build atual)

Instalado por cima em 2026-12-29 00:02 (406.457 bytes; SHA-256
`6F375940936694B3AE22B518C5ACE57502C75D5945A1B6B46B26ABB4D2E723B3`), com a sessão VeloTv
preservada; testes com o D-pad real e capturas de tela, sem crash ou exceção no logcat.

- **Buscadores no foco**: canal → Cima → “Buscar…” de canais; ao receber o foco o campo fica
  somente-leitura e o teclado virtual não abre. OK abre o teclado; um termo de teste filtrou para
  15 canais. Back fechou o teclado sem sair do app. Em Filmes, OK + um termo de teste filtrou para
  25 filmes; em Séries, para 22 séries; na busca lateral de Séries, o termo filtrou a lista de
  categorias.
- **Saída do campo**: fora de edição, as setas saem na hora (com texto no campo, Esquerda foi
  direto para a busca de categorias). Em edição, as setas horizontais movem o cursor e só saem nas
  bordas; Cima/Baixo saem do campo.
- **Cadeia do cabeçalho (Ao vivo)**: chevron de categorias `<` → Direita → busca de categorias →
  Direita → busca de canais → Direita → chevron de canais `>`. Com a lateral recolhida, o rail `>`
  → Direita → busca de canais.
- **Canais**: chevron `>`: Direita → Atualizar; Baixo → primeiro canal; Cima → aba ativa;
  Esquerda → busca de canais. Atualizar: Cima → chevron; Baixo → primeiro canal. Buscador: Baixo →
  primeiro canal; Esquerda → busca de categorias; Cima → aba ativa.
- **Categorias**: chevron `<`: Baixo → “Todos os canais”; Cima → aba ativa. Buscador: Baixo →
  “Todos os canais”; Esquerda → chevron; Cima → aba ativa. Lista: Cima → busca (e depois aba).
- **Recolher/expandir**: OK no chevron de categorias/canais mantém o foco no próprio chevron, ida e
  volta. Corrigido um `pendingPanelSelector` que ficava preso quando o React reaproveitava o botão
  (já focado), o que bloqueava o auto-foco do primeiro pôster ao trocar de aba.
- **Filmes/Séries**: após recolher/expandir e trocar de aba, o primeiro pôster recebe o foco
  em cada tela. Cima do pôster → busca da barra; Cima do primeiro item da lateral → busca de
  categorias (depois de percorrer os itens acima).
- **Estado final**: Ao vivo, o primeiro canal focado, buscas vazias.
- MuMu (fora do modo TV) não foi retestado nesta build; a mudança está no script injetado apenas em
  modo TV e no carregamento `?v=6` do `MainActivity`.

### HY320 — entrega atual (5 cards no modo TV + favoritos)

- **Instalação**: APK de 404.645 bytes (SHA-256
  `CA3C243D8D8FDC33BCEB630A91E62A768EE9709FC523A5753D1947516A840195`) instalado por cima com
  `adb -s <ip-do-aparelho>:5555 install -r`; pacote atualizado em 2026-12-28 23:30:26, versão 0.1.0
  (`versionCode 1`). A sessão VeloTv foi preservada: 326 canais em “Todos os canais”.
- **Filmes (VeloTv)**: 2.446 filmes e 5 cards por linha; coração no canto superior esquerdo e nota
  com estrela (`★ 5`, `★ 7.1` etc.) no canto superior direito; entrada “Favoritos” na barra
  lateral.
- **Favoritar pelo D-pad**: OK no primeiro card abriu o detalhe; Direita → “Favoritar” → OK deixou
  o botão “Favoritado” ativo e a lateral passou a “Favoritos 1”. Back voltou à grade com o coração
  preenchido no card. O filtro “Favoritos” mostrou “1 filme” e apenas aquele item.
- **Persistência**: após `am force-stop` e reabrir, Filmes → Favoritos continuou mostrando “1
  filme” e o mesmo item, sem crash ou erro no logcat.
- **Séries (VeloTv)**: 432 séries com 5 cards por linha, corações e notas com ★; “Favoritos 0” na
  lateral, independente do filme favoritado. O fluxo de favoritar uma série não foi executado no
  HY320.
- O app ficou aberto em Filmes → Favoritos, com o foco em “Favoritos 1”.

### HY320 — suporte a TV (testes de builds anteriores)

Ambiente: PGT-HY320 (`t950s_be311`), Android 13 (SDK 33), ABI `armeabi-v7a`, 1 GB RAM, tela
1280×720 (densidade 213), WebView Chromium 131.0.6778.200, sem touchscreen,
`FEATURE_LEANBACK`/`FEATURE_LEANBACK_ONLY`. Controle `ir_keypad` com D-pad, OK, Back, Home, Menu,
volume, números e teclas de mídia; também aceita air mouse.

**Debug (ADB + CDP):**

- Login VeloTv somente com o controle em ~4,3 s (dados limpos); a sessão persistiu após
  `am force-stop` e reabertura com uma única instância.
- Foco automático no primeiro canal, com aro ciano visível; OK iniciou o HLS e o tempo
  avançou sem pausas. Caminho D-pad: canal → Direita (vídeo) → Cima (play/pause) → Direita
  (tela cheia); OK alterna e o foco permanece no botão. Tela cheia CSS
  (`player.is-pseudo-fullscreen`) entrou e saiu pelo D-pad.
- Menu pausou/retomou o vídeo com Toast (“Vídeo pausado”/“Vídeo retomado”).
- Campos de busca fora da ordem de foco (`tabindex="-1"`): canal → Atualizar → Recolher canais →
  abas Filmes/Séries.
- Troca de aba com auto-foco no primeiro pôster (corrida corrigida). Filmes: 2.446 itens;
  Séries: 432 itens (63 pôsteres renderizados).
- Detalhe de filme e de série: foco em “Assistir”, aguardando o botão habilitar; overlay abre com
  foco em play/pause; Back fecha o player e devolve o foco ao “Assistir”; o segundo Back fecha o
  detalhe e devolve o foco ao pôster.
- VOD via proxy com IPv4: primeiro manifesto e segmentos em status 200 para `cdncore.shop`;
  o primeiro filme iniciou em ~8,6 s (overlay ~1,0 s) e o primeiro episódio em ~7,9 s
  (~1,6 s de overlay), sem erros de console ou exceções. Os atrasos de ~40 s observados antes do
  pré-aquecimento não se repetiram com o CDN aquecido.
- Memória após VOD: PSS ~66,8 MB, RSS ~120,9 MB e MemAvailable ~300 MB.
- Verificações estáticas: typechecks Node/web/WebPlayer, `node --check` do `iptv-tv.js` e `php -l`
  nos 6 arquivos PHP, todos sem erros.

**Release final (`com.iptvelectrom.app`, instalado de `dist`, debug desinstalado, sem CDP):**

- Instalado e iniciado a frio em ~6,3 s; o pré-aquecimento do CDN registrou HTTP 404 em 1,64 s.
- Login VeloTv somente com D-pad; 326 canais e o primeiro canal auto-focado. A sessão persistiu após
  force-stop e reabertura.
- OK iniciou o canal; Menu mostrou “Vídeo pausado” e retomou; o D-pad entrou e saiu da tela cheia
  CSS.
- Filmes via D-pad: 2.446 filmes; o primeiro pôster recebeu foco automático;
  detalhe com foco em “Assistir”; o filme reproduziu via proxy; Back fechou o player e voltou ao
  detalhe, e o segundo Back voltou ao pôster.
- Sem crash, exceção de SSL ou falha de IPv4 nos logs.

### MuMu Player 12 — entrega anterior (Android 12 / WebView 110)

Ambiente: MuMu Player 12, Android 12 (API 32), x86_64, WebView Chromium 110.0.5481.154.

- **Release instalado e aberto**: `com.iptvelectrom.app`, login VeloTv, catálogo ao vivo com
  326 canais, reprodução do primeiro canal por capturas de tela antes/depois e `onBackPressed`.
- **Release**: sessão VeloTv persistiu depois de encerrar o processo e reabrir; a porta
  `39080` foi reutilizada e o login não foi pedido de novo.
- **Release**: back no player de filme fechou o overlay e voltou ao detalhe; back normal na tela
  principal voltou à launcher.
- **Release**: botão de tela cheia do player ao vivo entrou no modo CSS (topo, categorias e lista
  de canais ocultos) e o Voltar restaurou a tela normal.
- **Debug**: com apenas uma instância do app ativa, o primeiro canal reproduziu por mais de 10 s sem
  pausas; ao ir para a Home o vídeo pausou (10,55 s) e não retomou sozinho ao voltar. As pausas
  intermitentes observadas em testes com debug e release abertos ao mesmo tempo eram disputa de
  mídia/foco entre as duas instâncias, não do player.
- **Build de debug (mesmo código, com WebView debugging)**: login VeloTv, 326 canais e 10
  categorias; 35 s de ao vivo com 10 manifestos `_cb` distintos, 12 segmentos e avanço de
  8,2 s para 43,3 s, sem erros de console ou exceções.
- **Build de debug**: catálogo de 2.446 filmes e 1.613 séries; detalhe de filme e de série;
  o primeiro filme reproduzido 25 s via proxy (1 manifesto + 8 segmentos, status 200);
  o primeiro episódio reproduzido via proxy, sem erros.
- **Backend Java no JVM**: catálogo VeloTv comparado ao backend PHP; contagens idênticas
  (326 canais, 2.446 filmes, 1.613 séries), `vod_info` e `series_info` equivalentes e proxy com
  `206 Partial Content`. O cache-buster e a preservação de URL assinada foram testados com um
  upstream local que ecoa a query string.
- **Cookie**: sem cookie/`cookie` errado devolve `403` em `/api.php`; com o cookie de sessão a
  API responde normalmente. O WebView real enviou o cookie em todas as chamadas, inclusive no
  proxy de VOD.

Observação sobre Xtream: na entrega anterior não havia credenciais reais disponíveis e a rota
`a=api` foi exercitada com um upstream de eco. Nesta entrega, um provedor Xtream real foi usado
no WebPlayer/Quetta e no `.exe` portable (login e filtro de categorias); no MuMu Play, o APK de
release atual fez login limpo no provedor e validou uma categoria (67) e Todos os canais (551). O VOD
desse provedor no Android não foi refeito nesta rodada.

## Diferenças e limitações

- A normalização dos títulos para gerar o `series_id` sintético usa NFD no Java e remove
  diacríticos de forma mais ampla que o mapa manual do PHP. Em raros títulos (por exemplo
  "Os Assassinatos de Åre") o ID pode diferir do PHP; dentro do app ele é consistente, pois
  catálogo e `series_info` usam o mesmo backend.
- O app Android usa WebView + `hls.js`, não Media3. Codecs que o WebView não decodifica (por
  exemplo HEVC ou AC3) continuam dependendo do dispositivo; a imagem e o carregamento são os
  mesmos do WebPlayer.
- O layout é o do WebPlayer; não é um app Android TV nativo de loja. Em aparelhos leanback ou sem
  touchscreen, o modo TV adapta foco, D-pad, play/pause e tela cheia; celulares/tablets com toque
  usam o layout compacto injetado pelo app.
- Em hosts dual-stack o app tenta IPv4 primeiro; redes em que só o IPv6 funciona continuam usando
  o fallback pelo hostname.
- O pré-aquecimento do CDN só existe no modo TV e reduz o primeiro acesso ao VOD; a montagem do
  catálogo VOD ainda depende da API de terceiros e pode levar até ~20 s.
- Sem picture-in-picture ou reprodução em segundo plano; `onPause` pausa explicitamente os
  vídeos do WebView e depois pausa o próprio WebView.
- O host e o app_key do VeloTv são os mesmos já usados pelo desktop/WebPlayer. A API é de
  terceiros e pode mudar; se mudar, ajuste `VeloService.java`.
- Downloads/atualizações do app não são gerenciados por loja; distribua o APK manualmente.
- O nome de exibição/launcher é **IPTV Electrom**, e o ícone adaptativo usa o gradiente e o
  símbolo de play do projeto. O repositório/projeto usa o nome **IptvPlayElectrom**; o nome interno
  do app foi mantido nesta versão.

## Referências

- [WebPlayer/README.md](../WebPlayer/README.md) — frontend, proxy PHP e desempenho.
- [README.md](../README.md) — visão geral do projeto e app desktop Electron.
