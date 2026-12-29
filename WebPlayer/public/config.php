<?php
/**
 * Configuração do IPTV Electrom WebPlayer.
 *
 * Este arquivo é copiado para dentro de dist/ no build. Edite a cópia que está
 * publicada no servidor (ou este, se preferir versionar a configuração).
 */
return [
    /**
     * Repassa playlists (.m3u8) e segmentos (.ts, .mp4, chaves) pelo servidor,
     * resolvendo o CORS que o navegador aplica ao player.
     *
     * Custo: toda a banda do stream passa pela sua VPS. Se o provedor já envia
     * cabeçalhos CORS nas mídias, pode desligar.
     */
    'proxy_streams' => true,

    /**
     * Hosts que o proxy pode acessar, ex.: ['meuservidor.com', 'cdn.example.net'].
     *
     * Vazio = qualquer host http/https (prático para uso pessoal). Em VPS
     * pública, preencha a lista: sem ela o api.php funciona como um proxy
     * aberto para qualquer URL da internet.
     */
    'allowed_hosts' => [],

    /** Tempo máximo, em segundos, das chamadas à API do Xtream. */
    'timeout' => 20,

    /** User-Agent enviado ao provedor. */
    'user_agent' => 'IPTV-Electrom-Web/0.1',
];
