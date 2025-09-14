const express = require('express');
const fetch = require('node-fetch');
const peerflix = require('peerflix');
const cors = require('cors');
const path = require('path');
const os = require('os');
const fs = require('fs');
const config = require('./config.json');

const app = express();
const BACKEND_PORT = 8000;
const PEERFLIX_PORT = 8888;
let engine = null;

const DOWNLOAD_PATH = path.join(os.homedir(), 'Poxyo', 'temp_downloads');

const cleanTempFolder = () => { try { fs.rmSync(DOWNLOAD_PATH, { recursive: true, force: true }); fs.mkdirSync(DOWNLOAD_PATH, { recursive: true }); } catch (e) {} };

const videoServer = express();
videoServer.get('/', async (req, res) => {
    if (!engine) { return res.status(404).send('Stream engine not active.'); }
    for (let i = 0; i < 30; i++) {
        if (engine.files && engine.files.length > 0) {
            const largestFile = engine.files.reduce((a, b) => (a.length > b.length ? a : b));
            if (largestFile && largestFile.length > 0) break;
        }
        await new Promise(resolve => setTimeout(resolve, 500));
    }
    if (!engine.files || !engine.files.length) { return res.status(504).send('Timed out waiting for torrent metadata.'); }
    const file = engine.files.reduce((a, b) => (a.length > b.length ? a : b));
    const total = file.length;
    console.log(`[Media Server] Streaming file: ${file.name}`);
    const range = req.headers.range;
    if (range) {
        const parts = range.replace(/bytes=/, "").split("-");
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
        const chunksize = (end - start) + 1;
        res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${total}`, 'Accept-Ranges': 'bytes', 'Content-Length': chunksize, 'Content-Type': `video/${path.extname(file.name).slice(1) || 'mp4'}` });
        file.createReadStream({ start, end }).pipe(res);
    } else {
        res.writeHead(200, { 'Content-Length': total, 'Content-Type': `video/${path.extname(file.name).slice(1) || 'mp4'}` });
        file.createReadStream().pipe(res);
    }
});
videoServer.listen(PEERFLIX_PORT, '0.0.0.0', () => console.log(`[Media Server] Video server is running on port ${PEERFLIX_PORT}.`));

const searchJackett = async (query) => {
    try {
        const jackettUrl = `${config.JACKETT_URL}/api/v2.0/indexers/all/results?apikey=${config.JACKETT_API_KEY}&Query=${encodeURIComponent(query)}`;
        const response = await fetch(jackettUrl);
        if (!response.ok) { throw new Error(`Jackett API responded with status: ${response.status}`); }
        const data = await response.json();
        if (!data.Results || data.Results.length === 0) return [];
        return data.Results.map(t => ({
            name: t.Title,
            seeders: Number(t.Seeders),
            infoHash: t.InfoHash ? t.InfoHash.toLowerCase() : (t.MagnetUri && typeof t.MagnetUri === 'string' ? t.MagnetUri.match(/urn:btih:([a-fA-F0-9]{40})/)?.[1].toLowerCase() : null),
            source: t.Indexer
        })).filter(t => t.infoHash);
    } catch (e) { console.error('[Backend] Jackett search failed:', e.message); return []; }
};

const curateSourceResults = (results) => { if (!results || results.length === 0) return []; results.sort((a, b) => b.seeders - a.seeders); const qMap = { '4K': null, '1080p': null, '720p': null }; results.forEach(t => { const n = t.name.toLowerCase(); if ((n.includes('2160p') || n.includes('4k')) && !qMap['4K']) qMap['4K'] = t; else if (n.includes('1080p') && !qMap['1080p']) qMap['1080p'] = t; else if (n.includes('720p') && !qMap['720p']) qMap['720p'] = t; }); return Object.keys(qMap).filter(q => qMap[q]).map(q => ({ ...qMap[q], quality: q })); };

app.use(cors());
app.use(express.json());

app.post('/search', async (req, res) => {
    const { title, year, season, episode } = req.body;
    const isMovieSearch = !season;
    const searchQuery = isMovieSearch ? `${title} ${year}` : `${title} S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
    console.log(`[Backend] Performing universal search via Jackett for: ${searchQuery}`);
    
    let jackettResults = await searchJackett(searchQuery);

    // --- DEFINITIVE FIX: The Strict Episode Filter ---
    if (!isMovieSearch) {
        const episodeIdentifier = `s${String(season).padStart(2, '0')}e${String(episode).padStart(2, '0')}`;
        console.log(`[Backend] Applying strict filter for episode: ${episodeIdentifier}`);
        jackettResults = jackettResults.filter(t => t.name.toLowerCase().includes(episodeIdentifier));
        console.log(`[Backend] Filtered down to ${jackettResults.length} exact episode matches.`);
    }

    const curatedResults = curateSourceResults(jackettResults);
    console.log(`[Backend] Curated ${curatedResults.length} best-of-quality results from Jackett.`);
    res.json(curatedResults);
});

const trackers = [ 'udp://tracker.openbittorrent.com:80', 'udp://tracker.opentrackr.org:1337/announce' ];
const trackerString = trackers.map(t => `&tr=${encodeURIComponent(t)}`).join('');

app.get('/start-and-wait/:infoHash', (req, res) => {
    if (engine) {
        const oldEngine = engine;
        setTimeout(() => { oldEngine.destroy(); cleanTempFolder(); }, 100);
    }
    const { infoHash } = req.params;
    const magnetLink = `magnet:?xt=urn:btih:${infoHash}${trackerString}`;
    engine = peerflix(magnetLink, { uploads: 0, path: DOWNLOAD_PATH });
    engine.on('error', (err) => { if (!res.headersSent) { res.status(500).json({ error: 'Peerflix engine failed to start.' }); } });
    const waitForMetadata = async () => {
        for (let i = 0; i < 30; i++) {
            if (engine && engine.files && engine.files.length > 0) {
                const largestFile = engine.files.reduce((a, b) => (a.length > b.length ? a : b));
                if (largestFile && largestFile.length > 0) { return res.json({ status: 'ready' }); }
            }
            await new Promise(resolve => setTimeout(resolve, 500));
        }
        if (!res.headersSent) { res.status(504).json({ error: 'Timed out waiting for torrent metadata.' }); }
    };
    engine.once('ready', waitForMetadata);
});

app.listen(BACKEND_PORT, '0.0.0.0', () => { console.log(`[Backend] Control server running on port ${BACKEND_PORT}.`); });
