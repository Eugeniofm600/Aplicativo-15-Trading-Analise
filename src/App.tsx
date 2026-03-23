/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, FormEvent, useEffect, useRef, useMemo } from 'react';
import { GoogleGenAI } from "@google/genai";
import { Search, Globe, ExternalLink, Loader2, History, Trash2, Clock, ChevronRight, GanttChartSquare, AlertTriangle, Copy, Check, Sun, Moon, Printer, Share2, Link, TrendingUp, TrendingDown, Activity, MessageSquare, DollarSign, Phone, Smartphone, MessageCircle, Send, BarChart3, Settings2, Image as ImageIcon, X, Upload, FileText } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import useWebSocket from 'react-use-websocket';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area, ComposedChart, Bar } from 'recharts';

// Error Boundary Component
function ErrorBoundary({ children }: { children: React.ReactNode }) {
  const [hasError, setHasError] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    const handleError = (event: ErrorEvent) => {
      setHasError(true);
      setError(event.error);
    };
    window.addEventListener('error', handleError);
    return () => window.removeEventListener('error', handleError);
  }, []);

  if (hasError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-stone-50">
        <div className="max-w-md w-full bg-white p-8 rounded-3xl border border-red-100 shadow-xl text-center">
          <div className="w-16 h-16 bg-red-50 text-red-500 rounded-full flex items-center justify-center mx-auto mb-6">
            <AlertTriangle className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-bold text-stone-900 mb-2">Ops! Algo deu errado</h1>
          <p className="text-stone-500 mb-6">Ocorreu um erro inesperado na aplicação. Por favor, tente recarregar a página.</p>
          <button 
            onClick={() => window.location.reload()}
            className="w-full bg-stone-900 text-white py-3 rounded-xl font-medium hover:bg-stone-800 transition-colors"
          >
            Recarregar Página
          </button>
          {error && (
            <details className="mt-6 text-left">
              <summary className="text-xs text-stone-400 cursor-pointer hover:text-stone-600 transition-colors">Ver detalhes do erro</summary>
              <pre className="mt-2 p-4 bg-stone-50 rounded-xl text-[10px] text-stone-500 overflow-x-auto font-mono">
                {error.message}
                {error.stack}
              </pre>
            </details>
          )}
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

// Initialize Gemini API
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

interface GroundingSource {
  title: string;
  uri: string;
}

interface HistoryItem {
  id: string;
  query: string;
  response: string;
  sources: GroundingSource[];
  timestamp: number;
}

const Signature = ({ timestamp }: { timestamp?: string }) => {
  const displayTime = timestamp || new Date().toISOString().replace('T', ' ').substring(0, 19) + ' UTC';
  return (
    <pre className="text-[10px] md:text-xs font-mono text-stone-500 dark:text-zinc-500 leading-tight bg-white dark:bg-zinc-900/50 p-6 rounded-[2rem] border border-stone-200 dark:border-zinc-800 shadow-sm overflow-x-auto inline-block text-left">
{`┌─────────────────────────────────────────────────────────┐
│  📱 App desenvolvido por Eugénio Francisco Mandlhate    │
│  ✉️ Contato: mandhate@gmail.com                          │
│  ⚠️ Aviso: Análises apenas para fins educacionais.      │
│     Trading envolve riscos. Não recomendamos            │
│     decisões financeiras baseadas exclusivamente        │
│     neste app.                                          │
│  🕒 Análise gerada em: ${displayTime}           │
│  🔄 Versão: 2.0 – Terminal Trader Pro                   │
└─────────────────────────────────────────────────────────┘`}
    </pre>
  );
};

// Technical Indicator Helpers
const calculateSMA = (data: any[], period: number) => {
  return data.map((item, index) => {
    if (index < period - 1) return { ...item, [`sma${period}`]: null };
    const slice = data.slice(index - period + 1, index + 1);
    const sum = slice.reduce((acc, curr) => acc + parseFloat(curr.close), 0);
    return { ...item, [`sma${period}`]: sum / period };
  });
};

const calculateRSI = (data: any[], period: number = 14) => {
  let gains = 0;
  let losses = 0;
  
  return data.map((item, index) => {
    if (index === 0) return { ...item, rsi: 50 };
    const change = parseFloat(item.close) - parseFloat(data[index - 1].close);
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? -change : 0;
    
    if (index < period) {
      gains += gain;
      losses += loss;
      return { ...item, rsi: 50 };
    }
    
    const avgGain = (gains * (period - 1) + gain) / period;
    const avgLoss = (losses * (period - 1) + loss) / period;
    gains = avgGain;
    losses = avgLoss;
    
    const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    return { ...item, rsi: 100 - (100 / (1 + rs)) };
  });
};

const calculateMACD = (data: any[]) => {
  const ema12 = calculateEMA(data, 12, 'ema12');
  const ema26 = calculateEMA(ema12, 26, 'ema26');
  
  const withMacd = ema26.map(item => ({
    ...item,
    macd: (item.ema12 && item.ema26) ? item.ema12 - item.ema26 : null
  }));
  
  return calculateEMA(withMacd, 9, 'signal', 'macd');
};

const calculateEMA = (data: any[], period: number, key: string, sourceKey: string = 'close') => {
  const k = 2 / (period + 1);
  let ema = parseFloat(data[0][sourceKey]);
  
  return data.map((item, index) => {
    if (index === 0) return { ...item, [key]: ema };
    const val = parseFloat(item[sourceKey]);
    ema = val * k + ema * (1 - k);
    return { ...item, [key]: ema };
  });
};

// Trading Chart Component
const TradingChart = ({ query, theme }: { query: string; theme: 'light' | 'dark' }) => {
  const [timeframe, setTimeframe] = useState('1h');
  const [indicators, setIndicators] = useState({ sma: true, rsi: false, macd: false });
  const [chartData, setChartData] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const symbolMap: Record<string, string> = {
    'EUR/USD': 'EURUSDT', 'GBP/USD': 'GBPUSDT', 'USD/JPY': 'USDJPY',
    'USD/CAD': 'USDCAD', 'AUD/USD': 'AUDUSDT', 'USD/CHF': 'USDCHF',
    'BTC/USD': 'BTCUSDT', 'ETH/USD': 'ETHUSDT', 'BTC': 'BTCUSDT', 'ETH': 'ETHUSDT'
  };

  const symbol = useMemo(() => {
    const normalized = query.toUpperCase().replace(/[\/\s-]/g, '');
    if (symbolMap[normalized]) return symbolMap[normalized];
    const key = Object.keys(symbolMap).find(k => k.replace(/[\/\s-]/g, '') === normalized);
    if (key) return symbolMap[key];
    if (normalized.length >= 3 && normalized.length <= 5) return `${normalized}USDT`;
    return null;
  }, [query]);

  useEffect(() => {
    if (!symbol) return;
    
    const fetchData = async () => {
      setLoading(true);
      try {
        const response = await fetch(`https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${timeframe}&limit=100`);
        const data = await response.json();
        
        let formattedData = data.map((d: any) => ({
          time: new Date(d[0]).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          open: d[1], high: d[2], low: d[3], close: d[4], volume: d[5]
        }));

        // Apply indicators
        formattedData = calculateSMA(formattedData, 20);
        formattedData = calculateRSI(formattedData, 14);
        formattedData = calculateMACD(formattedData);

        setChartData(formattedData);
      } catch (e) {
        console.error('Failed to fetch chart data:', e);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 60000);
    return () => clearInterval(interval);
  }, [symbol, timeframe]);

  if (!symbol) return null;

  return (
    <div className="bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-[2.5rem] p-6 mb-8 shadow-sm no-print">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-emerald-100 dark:bg-emerald-900/30 rounded-xl text-emerald-600 dark:text-emerald-400">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold dark:text-white">Gráfico Técnico: {symbol}</h3>
            <p className="text-xs text-stone-400 dark:text-zinc-500">Dados históricos em tempo real</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {['15m', '1h', '4h', '1d'].map(tf => (
            <button
              key={tf}
              onClick={() => setTimeframe(tf)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${timeframe === tf ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-900/20' : 'bg-stone-50 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400 hover:bg-stone-100 dark:hover:bg-zinc-700'}`}
            >
              {tf.toUpperCase()}
            </button>
          ))}
          <div className="w-px h-6 bg-stone-200 dark:bg-zinc-800 mx-1" />
          <button
            onClick={() => setIndicators(prev => ({ ...prev, sma: !prev.sma }))}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${indicators.sma ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/20' : 'bg-stone-50 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400'}`}
          >
            SMA
          </button>
          <button
            onClick={() => setIndicators(prev => ({ ...prev, rsi: !prev.rsi }))}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${indicators.rsi ? 'bg-purple-600 text-white shadow-lg shadow-purple-900/20' : 'bg-stone-50 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400'}`}
          >
            RSI
          </button>
          <button
            onClick={() => setIndicators(prev => ({ ...prev, macd: !prev.macd }))}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${indicators.macd ? 'bg-orange-600 text-white shadow-lg shadow-orange-900/20' : 'bg-stone-50 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400'}`}
          >
            MACD
          </button>
        </div>
      </div>

      <div className="h-[350px] w-full">
        {loading ? (
          <div className="h-full flex items-center justify-center">
            <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={theme === 'dark' ? '#27272a' : '#f1f1f1'} />
              <XAxis dataKey="time" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#888' }} />
              <YAxis domain={['auto', 'auto']} orientation="right" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#888' }} />
              <Tooltip 
                contentStyle={{ backgroundColor: theme === 'dark' ? '#18181b' : '#fff', border: 'none', borderRadius: '12px', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                itemStyle={{ fontSize: '12px', fontWeight: 'bold' }}
              />
              <Area type="monotone" dataKey="close" stroke="#6366f1" fillOpacity={0.1} fill="#6366f1" strokeWidth={2} />
              {indicators.sma && <Line type="monotone" dataKey="sma20" stroke="#ec4899" dot={false} strokeWidth={1.5} />}
              {indicators.rsi && <Line type="monotone" dataKey="rsi" stroke="#a855f7" dot={false} strokeWidth={1.5} yAxisId="rsi" />}
              {indicators.macd && <Bar dataKey="macd" fill="#f97316" opacity={0.5} />}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
};

// Live Price Ticker Component
const LivePriceTicker = ({ query }: { query: string }) => {
  const symbolMap: Record<string, string> = {
    'EUR/USD': 'eurusdt',
    'GBP/USD': 'gbpusdt',
    'USD/JPY': 'usdjpy',
    'USD/CAD': 'usdcad',
    'AUD/USD': 'audusdt',
    'USD/CHF': 'usdchf',
    'BTC/USD': 'btcusdt',
    'ETH/USD': 'ethusdt',
    'BTC': 'btcusdt',
    'ETH': 'ethusdt',
    'EURUSD': 'eurusdt',
    'GBPUSD': 'gbpusdt',
    'USDJPY': 'usdjpy',
  };

  const detectedSymbol = useMemo(() => {
    const normalized = query.toUpperCase().replace(/[\/\s-]/g, '');
    // Try exact match in map
    if (symbolMap[normalized]) return symbolMap[normalized];
    // Try if normalized is already a key
    const key = Object.keys(symbolMap).find(k => k.replace(/[\/\s-]/g, '') === normalized);
    if (key) return symbolMap[key];
    // If it looks like a crypto symbol (3-5 chars)
    if (normalized.length >= 3 && normalized.length <= 5) return `${normalized.toLowerCase()}usdt`;
    return null;
  }, [query]);

  const socketUrl = detectedSymbol ? `wss://stream.binance.com:9443/ws/${detectedSymbol}@ticker` : null;
  
  const { lastJsonMessage } = useWebSocket(socketUrl || '', {
    shouldReconnect: () => true,
    onOpen: () => console.log('WebSocket connected for', detectedSymbol),
    onClose: () => console.log('WebSocket disconnected'),
  });

  const [priceData, setPriceData] = useState<{ price: string; change: string; isUp: boolean } | null>(null);

  useEffect(() => {
    if (lastJsonMessage) {
      const msg = lastJsonMessage as any;
      setPriceData({
        price: parseFloat(msg.c).toString(),
        change: msg.P,
        isUp: parseFloat(msg.p) >= 0
      });
    }
  }, [lastJsonMessage]);

  if (!detectedSymbol || !priceData) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex items-center gap-4 px-6 py-3 bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-2xl shadow-sm mb-6 no-print"
    >
      <div className="flex items-center gap-2">
        <Activity className="w-4 h-4 text-emerald-500 animate-pulse" />
        <span className="text-xs font-bold uppercase tracking-wider text-stone-400 dark:text-zinc-500">Live Feed</span>
      </div>
      <div className="h-4 w-px bg-stone-200 dark:bg-zinc-800" />
      <div className="flex items-center gap-3">
        <span className="font-mono font-bold text-lg dark:text-white">
          {query.toUpperCase()}
        </span>
        <span className="font-mono text-xl font-black text-emerald-600 dark:text-emerald-400">
          {parseFloat(priceData.price).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 5 })}
        </span>
        <div className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold ${priceData.isUp ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'}`}>
          {priceData.isUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
          {priceData.change}%
        </div>
      </div>
    </motion.div>
  );
};

export default function App() {
  const [query, setQuery] = useState('');
  const [response, setResponse] = useState('');
  const [sources, setSources] = useState<GroundingSource[]>([]);
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [capital, setCapital] = useState<string>('1000');
  const [phoneNumber, setPhoneNumber] = useState<string>('+258849006460');
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('app_theme');
      if (saved === 'dark' || saved === 'light') return saved;
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light';
  });

  useEffect(() => {
    const root = window.document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('app_theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => prev === 'light' ? 'dark' : 'light');
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(response);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePrint = () => {
    window.print();
  };

  const handleWhatsAppShare = () => {
    let alertText = response;
    const match = response.match(/SMS_ALERT:\s*\[(.*?)\]/);
    if (match && match[1]) {
      alertText = `🚀 TERMINAL TRADER PRO ALERT\n\n${match[1]}\n\n📊 Analise completa no terminal.`;
    }
    const text = encodeURIComponent(alertText);
    const cleanPhone = phoneNumber.replace(/\D/g, '');
    window.open(`https://wa.me/${cleanPhone}?text=${text}`, '_blank');
  };

  const handleSMSShare = () => {
    let alertText = response;
    const match = response.match(/SMS_ALERT:\s*\[(.*?)\]/);
    if (match && match[1]) {
      alertText = `TRADER PRO: ${match[1]}`;
    }
    const text = encodeURIComponent(alertText);
    const cleanPhone = phoneNumber.replace(/\D/g, '');
    window.location.href = `sms:${cleanPhone}?body=${text}`;
  };

  const handleShareLink = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('q', query);
    navigator.clipboard.writeText(url.toString());
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  };

  const popularSearches = [
    "Análise técnica da NVIDIA hoje",
    "Tendências do Ibovespa para esta semana",
    "Impacto da taxa Selic no mercado de ações",
    "Melhores ações de dividendos para 2026",
    "Análise fundamentalista da Petrobras",
    "Perspectivas do S&P 500 para o próximo trimestre",
    "Criptomoedas mais promissoras hoje",
    "Relatório de inflação e mercado financeiro"
  ];

  // Load history from localStorage on mount
  useEffect(() => {
    const savedHistory = localStorage.getItem('search_grounding_history');
    if (savedHistory) {
      try {
        setHistory(JSON.parse(savedHistory));
      } catch (e) {
        console.error('Failed to parse history:', e);
      }
    }
  }, []);

  // Handle suggestions logic
  useEffect(() => {
    if (query.trim().length > 1) {
      const historyQueries = history.map(h => h.query);
      const allPossible = Array.from(new Set([...historyQueries, ...popularSearches]));
      const filtered = allPossible
        .filter(q => q.toLowerCase().includes(query.toLowerCase()) && q.toLowerCase() !== query.toLowerCase())
        .slice(0, 5);
      setSuggestions(filtered);
      setShowSuggestions(filtered.length > 0);
    } else {
      setSuggestions([]);
      setShowSuggestions(false);
    }
  }, [query, history]);

  // Save history to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem('search_grounding_history', JSON.stringify(history));
  }, [history]);

  const handleSearch = async (e: FormEvent | string) => {
    if (typeof e !== 'string') e.preventDefault();
    
    const searchQuery = typeof e === 'string' ? e : query;
    if (!searchQuery.trim() && !selectedImage) return;

    setQuery(searchQuery);
    setShowSuggestions(false);
    setLoading(true);
    setResponse('');
    setSources([]);
    setError(null);

    try {
      const parts: any[] = [];
      
      if (searchQuery.trim()) {
        parts.push({ text: searchQuery });
      } else if (selectedImage) {
        parts.push({ text: "Analise esta imagem em detalhes. Se for um recibo, extraia os dados. Se for um menu, traduza ou resuma. Se for um gráfico financeiro, forneça uma análise técnica." });
      }

      if (selectedImage) {
        parts.push({
          inlineData: {
            data: selectedImage.split(',')[1],
            mimeType: "image/jpeg"
          }
        });
      }

      const result = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: { parts },
        config: {
          tools: selectedImage ? [] : [{ googleSearch: {} }],
          temperature: 0.2,
          maxOutputTokens: 4096,
          systemInstruction: selectedImage 
            ? "Você é um assistente inteligente capaz de ver e entender imagens. Sua tarefa é analisar a imagem fornecida (recibo, menu, gráfico, etc.) e fornecer extração de dados, traduções, resumos ou análises técnicas precisas conforme solicitado ou implícito pelo conteúdo da imagem."
            : "Você é um analista financeiro sênior especializado em mercado de capitais e operações bolsistas. Sua tarefa é fornecer análises precisas, detalhadas e fundamentadas em dados reais obtidos via Google Search. Ao analisar ações ou mercados, considere indicadores técnicos, fundamentos, notícias macroeconômicas e tendências de mercado. Seja objetivo e profissional."
        },
      });

      // Check for safety blocks
      if (result.candidates?.[0]?.finishReason === 'SAFETY') {
        setError('A resposta foi bloqueada pelos filtros de segurança do modelo. Por favor, tente uma pesquisa diferente.');
        return;
      }

      const text = result.text;
      const now = new Date();
      const timestamp = now.toISOString().replace('T', ' ').substring(0, 19) + ' UTC';
      const signature = `\n\n\`\`\`text\n┌─────────────────────────────────────────────────────────┐\n│  📱 App desenvolvido por Eugénio Francisco Mandlhate    │\n│  ✉️ Contato: mandhate@gmail.com                          │\n│  ⚠️ Aviso: Análises apenas para fins educacionais.      │\n│     Trading envolve riscos. Não recomendamos            │\n│     decisões financeiras baseadas exclusivamente        │\n│     neste app.                                          │\n│  🕒 Análise gerada em: ${timestamp}           │\n│  🔄 Versão: 2.0 – Terminal Trader Pro                   │\n└─────────────────────────────────────────────────────────┘\n\`\`\``;
      const responseText = (text || 'Nenhuma resposta foi gerada.') + signature;
      setResponse(responseText);
      setSelectedImage(null);
      setImagePreview(null);
      if (fileInputRef.current) fileInputRef.current.value = '';

      // Extract grounding sources
      let extractedSources: GroundingSource[] = [];
      const chunks = result.candidates?.[0]?.groundingMetadata?.groundingChunks;
      if (chunks) {
        extractedSources = chunks
          .filter(chunk => chunk.web)
          .map(chunk => ({
            title: chunk.web?.title || 'Fonte',
            uri: chunk.web?.uri || '',
          }));
        setSources(extractedSources);
      }

      // Add to history
      const newItem: HistoryItem = {
        id: crypto.randomUUID(),
        query: searchQuery,
        response: responseText,
        sources: extractedSources,
        timestamp: Date.now(),
      };
      setHistory(prev => {
        const filtered = prev.filter(h => h.query.toLowerCase() !== searchQuery.toLowerCase());
        return [newItem, ...filtered].slice(0, 50);
      });
    } catch (err: any) {
      console.error('Search error:', err);
      
      let userMessage = 'Ocorreu um erro inesperado. Por favor, tente novamente.';
      
      if (err.message?.includes('429') || err.status === 429) {
        userMessage = 'Limite de requisições atingido. Por favor, aguarde um momento e tente novamente.';
      } else if (err.message?.includes('400') || err.status === 400) {
        userMessage = 'Houve um problema com a sua solicitação. Verifique os termos da pesquisa.';
      } else if (err.message?.includes('403') || err.status === 403 || err.message?.includes('401') || err.status === 401) {
        userMessage = 'Erro de autenticação ou permissão. Verifique a configuração da chave de API.';
      } else if (err.message?.includes('fetch') || err.name === 'TypeError') {
        userMessage = 'Não foi possível conectar ao servidor. Verifique sua conexão com a internet.';
      } else if (err.message?.includes('SAFETY')) {
        userMessage = 'A resposta foi bloqueada pelos filtros de segurança. Tente reformular sua pergunta.';
      }
      
      setError(userMessage);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('q');
    if (q && !response && !loading) {
      handleSearch(q);
    }
  }, []);

  const clearHistory = () => {
    if (confirm('Are you sure you want to clear your search history?')) {
      setHistory([]);
    }
  };

  const selectHistoryItem = (item: HistoryItem) => {
    setQuery(item.query);
    setResponse(item.response);
    setSources(item.sources);
    setShowHistory(false);
    setShowSuggestions(false);
  };

  const selectSuggestion = (suggestion: string) => {
    setQuery(suggestion);
    handleSearch(suggestion);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64String = reader.result as string;
        setSelectedImage(base64String);
        setImagePreview(base64String);
      };
      reader.readAsDataURL(file);
    }
  };

  const removeImage = () => {
    setSelectedImage(null);
    setImagePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const runGlobalAnalysis = () => {
    const prompt = `Execute uma análise abrangente seguindo estritamente os passos abaixo:

1. Recolha de Dados Governamentais e Bancários:
Recolha as últimas declarações, atas de reuniões ou decisões políticas relevantes das seguintes entidades:
* Governo dos Estados Unidos e Fed (Federal Reserve).
* União Europeia (Comissão Europeia) e BCE (Banco Central Europeu).
* Governo da China e PBOC (People's Bank of China).
* Governo da Rússia e Banco Central da Rússia.
* Governo do Japão e BOJ (Bank of Japan).

2. Alertas e Análise de Dados:
Com base nas informações recolhidas no passo 1, identifique quaisquer alertas (como mudanças de política monetária, tensões geopolíticas ou guidance hawkish/dovish). Relacione esses alertas com o comportamento atual dos ativos.

3. Síntese Final (Máx. 100 palavras):
Formule uma síntese de no máximo 100 palavras sobre os impactos atuais nos seguintes indicadores:
* Principais Índices Bolsistas (S&P 500, Nasdaq, Euro Stoxx 50, Nikkei 225).
* BTC (Bitcoin)
* USD (Dólar Americano - DXY)
* Oil (Petróleo WTI ou Brent)
* Ouro (XAU/USD)
* EUR (Euro)

A resposta deve começar com a síntese de 100 palavras no topo, seguida dos detalhes da recolha e análise.

### 4. Rodapé obrigatório (assinatura do programador)
Após todas as seções, inclua exatamente:
**Terminal Trader Pro - Eugénio Francisco Mandlhate**`;
    
    setQuery(prompt);
    handleSearch(prompt);
  };

  const run15MinTradingAnalysis = () => {
    const asset = (query.trim() && query.length < 50) ? query.trim() : "EUR/USD, GBP/USD, USD/JPY, USD/CAD, AUD/USD, USD/CHF";
    const prompt = `Você é o TERMINAL TRADER PRO AI, um analista quantitativo e trader institucional de elite. Sua missão é fornecer uma análise de 15 minutos ultra-detalhada para o(s) ativo(s): ${asset}.

### CONFIGURAÇÃO DO TERMINAL
- Capital Base: ${capital} USD
- Grounding: Ative Google Search para dados dos últimos 15 minutos.

### DIRETRIZES DE EXECUÇÃO
1. **Recolha Macro (Últimos 15 min)**:
   - Verifique declarações do Fed, BCE, BOJ, PBOC e governos (EUA, UE, China, Japão, Rússia).
   - Identifique dados econômicos de alto impacto (CPI, Taxas, Payroll) divulgados agora.
   - Analise o sentimento do DXY (Índice Dólar) e sua correlação com os pares.

2. **Análise de Direção e Volatilidade (Curto Prazo: 15-30 min)**:
   - Determine para cada par: **🟢 COMPRA ↑** ou **🔴 VENDA ↓**.
   - Avalie a Volatilidade (Baixa, Média, Alta) baseada no ATR ou movimentação recente.
   - **Gestão de Risco Dinâmica**:
     - Volatilidade Baixa: Risco 2% (Agressivo)
     - Volatilidade Média: Risco 1% (Padrão)
     - Volatilidade Alta: Risco 0.5% (Defensivo)
   - **Nota Especial para Capital Baixo**: Se o capital for <= 100 USD, sugira o uso de contas CENT ou alavancagem apropriada para permitir a execução com gestão de risco.

3. **Interface Visual (Terminal ASCII)**:
   Para cada ativo, gere um terminal compacto seguindo este modelo:
   
   \`\`\`text
   ┌─────────────────────────────────────────────────────────┐
   │  TERMINAL TRADER PRO v3.5 | ${asset.split(',')[0].trim()} | 15" ANALISE   │
   ├─────────────────────────────────────────────────────────┤
   │  PREÇO: [VALOR] | VAR: [▲/▼ %] | VOLAT: [BAIXA/MED/ALTA]│
   │  DIREÇÃO: [🟢 COMPRA / 🔴 VENDA]                          │
   ├─────────────────────────────────────────────────────────┤
   │  PRICE LADDER (DOM) & R:R VISUALIZATION:                │
   │  [ASK]  [PREÇO]  [BID]    [LEVELS]                      │
   │  0.4M   1.0895          🎯 TAKE PROFIT (R:R 1:2)        │
   │  1.2M   1.0890          │ [▓▓▓▓▓▓▓▓▓▓] GAIN             │
   │         1.0885   0.8M   ⭐️ ENTRY ZONE                   │
   │         1.0880   2.1M   │ [▓▓▓▓] LOSS                   │
   │         1.0875   3.5M   🛑 STOP LOSS                    │
   ├─────────────────────────────────────────────────────────┤
   │  ESTRATÉGIA: [RESUMO MACRO EM 1 LINHA]                  │
   │  LOTE: [VALOR] | R:R: [1:X] | RISCO SUGERIDO: [X%]      │
   └─────────────────────────────────────────────────────────┘
   \`\`\`

4. **Cálculos de Engenharia Financeira**:
   - Calcule o lote exato para ${capital} USD baseado no risco sugerido pela volatilidade.
   - Defina Stop Loss e Take Profit técnicos com alvo mínimo de 1.5x o risco.

### REGRAS DE OURO
- Nunca invente dados. Se não houver novidades, mantenha o viés anterior.
- Seja extremamente técnico e direto.
- Use ícones: 🟢/🔴, ▲/▼, ⭐️, 🛑, 🎯, ▓.

### FORMATO DE ALERTA PERSONALIZADO (OBRIGATÓRIO)
Ao final de cada análise de ativo, inclua uma linha com o formato exato:
SMS_ALERT: [Oportunidade de COMPRA/VENDA Ativo @ Preço | SL: XXX | TP: YYY | Motivo: Motivo Curto e Impactante]

### RODAPÉ OBRIGATÓRIO
Após todas as análises, inclua exatamente:
**Terminal Trader Pro - Eugénio Francisco Mandlhate**`;
    
    setQuery(prompt);
    handleSearch(prompt);
  };

  const runImmediateSignalReport = () => {
    const asset = (query.trim() && query.length < 50) ? query.trim() : "BTC/USD";
    const prompt = `Você é o TERMINAL TRADER PRO AI. Gere um RELATÓRIO DE EXECUÇÃO IMEDIATA para o ativo: ${asset}.

### CONFIGURAÇÃO
- Capital: ${capital} USD
- Objetivo: Identificar o momento exato de entrada (Buy/Sell).

### ESTRUTURA DO RELATÓRIO
1. **STATUS DE EXECUÇÃO**: [🟢 EXECUTAR AGORA / 🟡 AGUARDAR CONFIRMAÇÃO / 🔴 FORA DE ZONA]
2. **NÍVEIS DE PREÇO**:
   - Entrada Exata: [Valor]
   - Stop Loss: [Valor]
   - Take Profit: [Valor]
3. **GATILHO TÉCNICO**: Explique o motivo exato do timing (ex: cruzamento de médias, exaustão de preço, suporte/resistência).
4. **GESTÃO DE RISCO**: Lote sugerido para ${capital} USD.

### FORMATO DE ALERTA PERSONALIZADO (OBRIGATÓRIO)
SMS_ALERT: [SINAL IMEDIATO: ${asset} @ Preço | SL: XXX | TP: YYY | Status: EXECUTAR AGORA]

### RODAPÉ OBRIGATÓRIO
**Terminal Trader Pro - Eugénio Francisco Mandlhate**`;
    
    setQuery(prompt);
    handleSearch(prompt);
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-stone-50 dark:bg-zinc-950 text-stone-900 dark:text-zinc-100 font-sans selection:bg-emerald-100 dark:selection:bg-emerald-900/30 transition-colors duration-300">
      {/* Sidebar for History */}
      <AnimatePresence>
        {showHistory && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowHistory(false)}
              className="fixed inset-0 bg-stone-900/20 dark:bg-black/40 backdrop-blur-sm z-40"
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed right-0 top-0 bottom-0 w-full max-w-md bg-white dark:bg-zinc-900 shadow-2xl z-50 flex flex-col no-print"
            >
              <div className="p-6 border-bottom border-stone-100 dark:border-zinc-800 flex items-center justify-between">
                <h2 className="text-xl font-bold flex items-center gap-2 dark:text-white">
                  <History className="w-5 h-5 text-emerald-600" />
                  Search History
                </h2>
                <div className="flex gap-2">
                  <button
                    onClick={clearHistory}
                    className="p-2 text-stone-400 hover:text-red-500 transition-colors"
                    title="Clear History"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>
                  <button
                    onClick={() => setShowHistory(false)}
                    className="p-2 text-stone-400 dark:text-zinc-500 hover:text-stone-900 dark:hover:text-white transition-colors"
                  >
                    <ChevronRight className="w-6 h-6" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {history.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-stone-400 dark:text-zinc-600 space-y-2">
                    <Clock className="w-12 h-12 opacity-20" />
                    <p>No search history yet</p>
                  </div>
                ) : (
                  history.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => selectHistoryItem(item)}
                      className="w-full text-left p-4 rounded-2xl border border-stone-100 dark:border-zinc-800 hover:border-emerald-500 dark:hover:border-emerald-500 hover:bg-emerald-50/30 dark:hover:bg-emerald-900/10 transition-all group"
                    >
                      <p className="font-medium line-clamp-2 mb-1 group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors dark:text-zinc-200">
                        {item.query}
                      </p>
                      <p className="text-xs text-stone-400 dark:text-zinc-500 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(item.timestamp).toLocaleString()}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <header className="max-w-5xl mx-auto pt-8 md:pt-16 pb-8 px-4 md:px-8 flex justify-between items-start no-print">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex-1"
        >
          <div className="flex items-center gap-3 mb-4">
            <div className="p-2 bg-gradient-to-br from-indigo-500 to-pink-500 rounded-xl text-white shadow-lg shadow-indigo-200 dark:shadow-pink-900/20">
              <TrendingUp className="w-6 h-6" />
            </div>
            <h1 className="text-2xl md:text-4xl font-bold tracking-tight text-stone-900 dark:text-white">15" Trading Analise</h1>
          </div>
          <p className="text-stone-500 dark:text-zinc-400 text-base md:text-xl max-w-2xl">
            Análise financeira e operações em mercado bolsista. Powered by Gemini & Google Search.
          </p>
        </motion.div>
        
        <div className="flex gap-2">
          <motion.button
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={toggleTheme}
            className="p-3 bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-2xl shadow-sm hover:shadow-md hover:border-emerald-500 dark:hover:border-emerald-500 transition-all text-stone-600 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 active:scale-95"
            title={theme === 'light' ? 'Ativar Modo Escuro' : 'Ativar Modo Claro'}
          >
            {theme === 'light' ? <Moon className="w-6 h-6" /> : <Sun className="w-6 h-6" />}
          </motion.button>
          <motion.button
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={() => setShowHistory(true)}
            className="p-3 bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-2xl shadow-sm hover:shadow-md hover:border-emerald-500 dark:hover:border-emerald-500 transition-all text-stone-600 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 active:scale-95"
            title="View History"
          >
            <History className="w-6 h-6" />
          </motion.button>

          {response && (
            <div className="flex gap-2 border-l border-stone-200 dark:border-zinc-800 pl-2">
              <motion.button
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                onClick={handlePrint}
                className="p-3 bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-2xl shadow-sm hover:shadow-md hover:border-emerald-500 dark:hover:border-emerald-500 transition-all text-stone-600 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 active:scale-95"
                title="Print Analysis"
              >
                <Printer className="w-6 h-6" />
              </motion.button>
              <motion.button
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                onClick={handleShareLink}
                className="p-3 bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-2xl shadow-sm hover:shadow-md hover:border-emerald-500 dark:hover:border-emerald-500 transition-all text-stone-600 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 active:scale-95"
                title="Share Analysis Link"
              >
                {linkCopied ? <Check className="w-6 h-6" /> : <Link className="w-6 h-6" />}
              </motion.button>
              <motion.button
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                onClick={handleWhatsAppShare}
                className="p-3 bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-2xl shadow-sm hover:shadow-md hover:border-emerald-500 dark:hover:border-emerald-500 transition-all text-stone-600 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 active:scale-95"
                title="Enviar Alerta via WhatsApp"
              >
                <MessageCircle className="w-6 h-6" />
              </motion.button>
              <motion.button
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                onClick={handleSMSShare}
                className="p-3 bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-2xl shadow-sm hover:shadow-md hover:border-emerald-500 dark:hover:border-emerald-500 transition-all text-stone-600 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 active:scale-95"
                title="Enviar Alerta via SMS"
              >
                <Smartphone className="w-6 h-6" />
              </motion.button>
              <motion.button
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                onClick={handleCopy}
                className="p-3 bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-2xl shadow-sm hover:shadow-md hover:border-emerald-500 dark:hover:border-emerald-500 transition-all text-stone-600 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 active:scale-95"
                title="Copy Analysis"
              >
                {copied ? <Check className="w-6 h-6" /> : <Copy className="w-6 h-6" />}
              </motion.button>
            </div>
          )}
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 md:px-8 pb-24">
        {/* Trading Configuration Panel */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8 no-print">
          <div className="bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-2xl p-4 shadow-sm flex items-center gap-4">
            <div className="p-2 bg-indigo-100 dark:bg-indigo-900/30 rounded-xl text-indigo-600 dark:text-indigo-400">
              <DollarSign className="w-5 h-5" />
            </div>
            <div className="flex-1">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-400 dark:text-zinc-500 mb-1">Capital de Investimento (USD)</label>
              <input 
                type="number" 
                value={capital} 
                onChange={(e) => setCapital(e.target.value)}
                className="w-full bg-transparent border-none p-0 text-lg font-mono font-bold focus:ring-0 dark:text-white"
              />
            </div>
          </div>
          <div className="bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-2xl p-4 shadow-sm flex items-center gap-4">
            <div className="p-2 bg-pink-100 dark:bg-pink-900/30 rounded-xl text-pink-600 dark:text-pink-400">
              <Phone className="w-5 h-5" />
            </div>
            <div className="flex-1">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-400 dark:text-zinc-500 mb-1">Contacto WhatsApp (Alertas)</label>
              <input 
                type="text" 
                value={phoneNumber} 
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="w-full bg-transparent border-none p-0 text-lg font-mono font-bold focus:ring-0 dark:text-white"
              />
            </div>
          </div>
        </div>

        <div className="relative mb-10 no-print">
          <form onSubmit={handleSearch} className="relative z-20">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => query.length > 1 && suggestions.length > 0 && setShowSuggestions(true)}
              placeholder="Digite um ativo, tema ou envie uma imagem..."
              className="w-full bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-3xl py-4 md:py-6 pl-14 pr-32 text-base md:text-xl shadow-xl shadow-stone-200/50 dark:shadow-none focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all placeholder:text-stone-300 dark:placeholder:text-zinc-600 dark:text-white"
            />
            <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-stone-400 dark:text-zinc-500 w-6 h-6" />
            
            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
              <input
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                ref={fileInputRef}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-2 text-stone-400 hover:text-emerald-600 dark:text-zinc-500 dark:hover:text-emerald-400 transition-colors"
                title="Upload de Imagem"
              >
                <ImageIcon className="w-6 h-6" />
              </button>
              <button
                disabled={loading}
                className="bg-stone-900 dark:bg-indigo-600 text-white px-4 md:px-6 py-2 md:py-3 rounded-2xl font-semibold hover:bg-stone-800 dark:hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-95 shadow-lg shadow-stone-900/20 dark:shadow-indigo-900/20"
              >
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Analisar'}
              </button>
            </div>
          </form>

          {/* Image Preview */}
          <AnimatePresence>
            {imagePreview && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="absolute left-0 right-0 top-full mt-4 z-30"
              >
                <div className="bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-2xl p-3 shadow-xl inline-flex items-center gap-4">
                  <div className="relative w-16 h-16 rounded-lg overflow-hidden border border-stone-100 dark:border-zinc-800">
                    <img src={imagePreview} alt="Preview" className="w-full h-full object-cover" />
                    <button
                      onClick={removeImage}
                      className="absolute top-0 right-0 bg-red-500 text-white p-0.5 rounded-bl-lg hover:bg-red-600 transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="pr-4">
                    <p className="text-xs font-bold text-stone-400 dark:text-zinc-500 uppercase tracking-wider">Imagem Selecionada</p>
                    <p className="text-sm font-medium dark:text-white">Pronta para análise</p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Suggestions Dropdown */}
          <AnimatePresence>
            {showSuggestions && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="absolute top-full left-0 right-0 mt-2 bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-2xl shadow-xl z-30 overflow-hidden"
              >
                {suggestions.map((suggestion, idx) => (
                  <button
                    key={idx}
                    onClick={() => selectSuggestion(suggestion)}
                    className="w-full text-left px-14 py-3 hover:bg-emerald-50 dark:hover:bg-emerald-900/10 flex items-center gap-3 transition-colors group"
                  >
                    <Search className="w-4 h-4 text-stone-300 dark:text-zinc-600 group-hover:text-emerald-500" />
                    <span className="text-stone-600 dark:text-zinc-300 group-hover:text-emerald-900 dark:group-hover:text-emerald-400">{suggestion}</span>
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
          
          {/* Click outside to close suggestions */}
          {showSuggestions && (
            <div 
              className="fixed inset-0 z-10" 
              onClick={() => setShowSuggestions(false)}
            />
          )}
        </div>

        {/* Live Price Ticker */}
        <LivePriceTicker query={query} />

        {/* Trading Chart */}
        <TradingChart query={query} theme={theme} />

        {/* Templates Section */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-12 no-print">
          <button
            onClick={runGlobalAnalysis}
            className="flex items-center gap-3 px-4 py-3 bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border border-stone-200 dark:border-zinc-800 rounded-2xl hover:border-emerald-500 dark:hover:border-emerald-500 hover:bg-emerald-50/30 dark:hover:bg-emerald-900/10 transition-all text-sm font-semibold shadow-sm group"
          >
            <div className="p-1.5 bg-emerald-100 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 rounded-lg group-hover:bg-emerald-600 group-hover:text-white transition-colors">
              <Globe className="w-4 h-4" />
            </div>
            Análise Macro
          </button>
          
          <button
            onClick={run15MinTradingAnalysis}
            className="flex items-center gap-3 px-4 py-3 bg-indigo-600 text-white border border-indigo-500 rounded-2xl hover:bg-indigo-700 transition-all text-sm font-semibold shadow-lg shadow-indigo-900/20 group"
          >
            <div className="p-1.5 bg-white/20 text-white rounded-lg group-hover:bg-white/30 transition-colors">
              <Clock className="w-4 h-4" />
            </div>
            Trading Pro
          </button>

          <button
            onClick={runImmediateSignalReport}
            className="flex items-center gap-3 px-4 py-3 bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border border-stone-200 dark:border-zinc-800 rounded-2xl hover:border-orange-500 dark:hover:border-orange-500 hover:bg-orange-50/30 dark:hover:bg-orange-900/10 transition-all text-sm font-semibold shadow-sm group"
          >
            <div className="p-1.5 bg-orange-100 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400 rounded-lg group-hover:bg-orange-600 group-hover:text-white transition-colors">
              <Activity className="w-4 h-4" />
            </div>
            Momento Exato
          </button>
        </div>

        <AnimatePresence mode="wait">
          {(response || loading || error) && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8"
            >
              {loading ? (
                <div className="flex flex-col items-center justify-center py-20 text-stone-400 dark:text-zinc-500">
                  <Loader2 className="w-12 h-12 animate-spin mb-6 text-indigo-600 dark:text-indigo-500" />
                  <p className="animate-pulse text-lg font-medium">Analisando dados em tempo real...</p>
                </div>
              ) : error ? (
                <section className="bg-red-50 dark:bg-red-900/10 p-8 rounded-[2.5rem] border border-red-100 dark:border-red-900/20 shadow-xl text-center animate-in zoom-in-95 duration-300">
                  <div className="w-16 h-16 bg-red-100 dark:bg-red-900/20 text-red-500 dark:text-red-400 rounded-full flex items-center justify-center mx-auto mb-6">
                    <AlertTriangle className="w-8 h-8" />
                  </div>
                  <h3 className="text-xl font-bold text-red-900 dark:text-red-100 mb-2">Erro na Análise</h3>
                  <p className="text-red-700 dark:text-red-300 mb-6">{error}</p>
                  <button 
                    onClick={() => handleSearch(query)}
                    className="px-8 py-3 bg-red-600 text-white rounded-2xl font-medium hover:bg-red-700 transition-all active:scale-95 shadow-lg shadow-red-200 dark:shadow-red-900/20"
                  >
                    Tentar Novamente
                  </button>
                </section>
              ) : (
                <>
                  <section className="analysis-card bg-white dark:bg-zinc-900 p-6 md:p-10 rounded-[2.5rem] border border-stone-200 dark:border-zinc-800 shadow-2xl shadow-stone-200/50 dark:shadow-none relative group overflow-hidden">
                    <div className="absolute right-6 top-6 flex items-center gap-2 z-10 no-print">
                      <button
                        onClick={handleShareLink}
                        className="p-3 bg-stone-50 dark:bg-zinc-800 text-stone-400 dark:text-zinc-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-2xl transition-all active:scale-90"
                        title="Share Analysis Link"
                      >
                        {linkCopied ? <Check className="w-5 h-5" /> : <Link className="w-5 h-5" />}
                      </button>
                      <button
                        onClick={handleWhatsAppShare}
                        className="p-3 bg-stone-50 dark:bg-zinc-800 text-stone-400 dark:text-zinc-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-2xl transition-all active:scale-90"
                        title="Share to WhatsApp"
                      >
                        <MessageCircle className="w-5 h-5" />
                      </button>
                      <button
                        onClick={handleSMSShare}
                        className="p-3 bg-stone-50 dark:bg-zinc-800 text-stone-400 dark:text-zinc-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-2xl transition-all active:scale-90"
                        title="Share via SMS"
                      >
                        <Smartphone className="w-5 h-5" />
                      </button>
                      <button
                        onClick={handlePrint}
                        className="p-3 bg-stone-50 dark:bg-zinc-800 text-stone-400 dark:text-zinc-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-2xl transition-all active:scale-90"
                        title="Print Analysis"
                      >
                        <Printer className="w-5 h-5" />
                      </button>
                      <button
                        onClick={handleCopy}
                        className="p-3 bg-stone-50 dark:bg-zinc-800 text-stone-400 dark:text-zinc-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-2xl transition-all active:scale-90"
                        title="Copy Analysis"
                      >
                        {copied ? <Check className="w-5 h-5" /> : <Copy className="w-5 h-5" />}
                      </button>
                    </div>
                    
                    <div className="markdown-body dark:prose-invert">
                      <ReactMarkdown>{response}</ReactMarkdown>
                    </div>
                  </section>

                  {sources.length > 0 && (
                    <section className="animate-in fade-in slide-in-from-bottom-4 duration-700 no-print">
                      <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-stone-400 dark:text-zinc-500 mb-6 flex items-center gap-3">
                        <div className="h-px flex-1 bg-stone-200 dark:bg-zinc-800"></div>
                        <Globe className="w-4 h-4" /> Fontes de Dados
                        <div className="h-px flex-1 bg-stone-200 dark:bg-zinc-800"></div>
                      </h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {sources.map((source, idx) => (
                          <a
                            key={idx}
                            href={source.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between p-5 bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 rounded-3xl hover:border-emerald-500 dark:hover:border-emerald-500 hover:shadow-xl dark:hover:shadow-emerald-900/10 hover:-translate-y-1 transition-all group"
                          >
                            <div className="flex flex-col gap-1 overflow-hidden">
                              <span className="font-bold text-stone-800 dark:text-zinc-100 truncate">{source.title}</span>
                              <span className="text-xs text-stone-400 dark:text-zinc-500 truncate">{new URL(source.uri).hostname}</span>
                            </div>
                            <div className="p-2 bg-stone-50 dark:bg-zinc-800 text-stone-300 dark:text-zinc-600 group-hover:text-emerald-500 dark:group-hover:text-emerald-400 group-hover:bg-emerald-50 dark:group-hover:bg-emerald-900/20 rounded-xl transition-colors">
                              <ExternalLink className="w-4 h-4 flex-shrink-0" />
                            </div>
                          </a>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <footer className="max-w-5xl mx-auto px-4 md:px-8 pb-12 no-print">
        <div className="flex flex-col items-center gap-8">
          <Signature />
          <div className="text-center text-xs text-stone-400 dark:text-zinc-600">
            15" Trading Analise – Powered by Gemini 3 Flash & Google Search Grounding
          </div>
        </div>
      </footer>

      {/* Floating Action Bar - Shortcuts outside the report */}
      <AnimatePresence>
        {response && (
          <motion.div
            initial={{ opacity: 0, scale: 0.8, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.8, y: 20 }}
            className="fixed bottom-6 right-6 flex flex-col gap-3 z-40 no-print"
          >
            <button
              onClick={handlePrint}
              className="p-4 bg-emerald-600 text-white rounded-full shadow-2xl hover:bg-emerald-700 transition-all active:scale-90 flex items-center justify-center"
              title="Print Analysis"
            >
              <Printer className="w-6 h-6" />
            </button>
            <button
              onClick={handleWhatsAppShare}
              className="p-4 bg-white dark:bg-zinc-900 text-emerald-600 dark:text-emerald-400 border border-stone-200 dark:border-zinc-800 rounded-full shadow-2xl hover:border-emerald-500 transition-all active:scale-90 flex items-center justify-center"
              title="Share to WhatsApp"
            >
              <Share2 className="w-6 h-6" />
            </button>
            <button
              onClick={handleShareLink}
              className="p-4 bg-white dark:bg-zinc-900 text-stone-600 dark:text-zinc-400 border border-stone-200 dark:border-zinc-800 rounded-full shadow-2xl hover:border-emerald-500 transition-all active:scale-90 flex items-center justify-center"
              title="Share Analysis Link"
            >
              {linkCopied ? <Check className="w-6 h-6" /> : <Link className="w-6 h-6" />}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </ErrorBoundary>
  );
}
