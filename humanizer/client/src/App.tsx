import { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import './App.css';

interface DetectionResult {
  percentage: number;
  reasoning: string;
}

interface SentenceAnalysis {
  text: string;
  percentage: number;
  reasoning: string;
}

interface DetailedAnalysisResult {
  overallPercentage: number;
  sentences: SentenceAnalysis[];
}

interface HumanizeResult {
  humanizedText: string;
  explanation: string;
}

interface CodeHumanizeResult {
  humanizedCode: string;
  explanation: string;
}

function App() {
  const [mode, setMode] = useState<'text' | 'code'>('text');
  const [text, setText] = useState('');
  const [code, setCode] = useState('');
  const [result, setResult] = useState<DetectionResult | null>(null);
  const [detailedResult, setDetailedResult] = useState<DetailedAnalysisResult | null>(null);
  const [humanizeResult, setHumanizeResult] = useState<HumanizeResult | null>(null);
  const [codeResult, setCodeResult] = useState<CodeHumanizeResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [humanizing, setHumanizing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hoveredSentence, setHoveredSentence] = useState<SentenceAnalysis | null>(null);
  const [selectedSentence, setSelectedSentence] = useState<SentenceAnalysis | null>(null);
  const [isTyping, setIsTyping] = useState(false);
  const [showComparison, setShowComparison] = useState(false);
  const [clipboardStatus, setClipboardStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [pasteStatus, setPasteStatus] = useState<'idle' | 'pasted' | 'error'>('idle');

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout>>();

  const content = mode === 'text' ? text : code;
  const wordCount = content.trim() ? content.trim().split(/\s+/).length : 0;
  const charCount = content.length;
  const sentenceCount = mode === 'text' ? (content.match(/[.!?]+/g) || []).length : 0;

  const handleTyping = useCallback(() => {
    setIsTyping(true);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => setIsTyping(false), 800);
  }, []);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    };
  }, []);

  const scrollToResults = useCallback(() => {
    setTimeout(() => {
      resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  }, []);

  const handleDetect = async () => {
    if (!content.trim()) {
      setError(`Please enter some ${mode} to analyze.`);
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);
    setDetailedResult(null);
    setHumanizeResult(null);
    setCodeResult(null);

    try {
      const endpoint = mode === 'text' ? 'analyze-detailed' : 'detect';
      const response = await axios.post(`http://localhost:3001/api/${endpoint}`, { text: content });
      
      if (mode === 'text') {
        setDetailedResult(response.data);
        setResult({
          percentage: response.data.overallPercentage,
          reasoning: "Analysis complete. Hover over sentences to see details."
        });
      } else {
        setResult(response.data);
      }
      scrollToResults();
    } catch (err: any) {
      setError(err.response?.data?.error || 'An error occurred during detection.');
    } finally {
      setLoading(false);
    }
  };

  const getHeatmapColor = (percentage: number) => {
    if (percentage > 80) return '#ff4d4d';
    if (percentage > 50) return '#ff944d';
    if (percentage > 20) return '#ffff4d';
    return '#4dff4d';
  };

  const handleHumanize = async () => {
    if (!content.trim()) {
      setError(`Please enter some ${mode} to humanize.`);
      return;
    }

    setHumanizing(true);
    setError(null);
    setHumanizeResult(null);
    setCodeResult(null);

    try {
      const endpoint = mode === 'text' ? 'humanize' : 'humanize-code';
      const payload = mode === 'text' ? { text: content } : { code: content };
      const response = await axios.post(`http://localhost:3001/api/${endpoint}`, payload);
      
      if (mode === 'text') {
        setHumanizeResult(response.data);
        setShowComparison(true);
      } else {
        setCodeResult(response.data);
      }
      scrollToResults();
    } catch (err: any) {
      setError(err.response?.data?.error || 'An error occurred during humanization.');
    } finally {
      setHumanizing(false);
    }
  };

  const handlePaste = async () => {
    try {
      const clipText = await navigator.clipboard.readText();
      if (mode === 'text') {
        setText(clipText);
      } else {
        setCode(clipText);
      }
      setPasteStatus('pasted');
      setTimeout(() => setPasteStatus('idle'), 2000);
    } catch {
      setPasteStatus('error');
      setTimeout(() => setPasteStatus('idle'), 2000);
    }
  };

  const handleCopy = async (textToCopy: string) => {
    try {
      await navigator.clipboard.writeText(textToCopy);
      setClipboardStatus('copied');
      setTimeout(() => setClipboardStatus('idle'), 2000);
    } catch {
      setClipboardStatus('error');
      setTimeout(() => setClipboardStatus('idle'), 2000);
    }
  };

  const handleClear = () => {
    setText('');
    setCode('');
    setResult(null);
    setDetailedResult(null);
    setHumanizeResult(null);
    setCodeResult(null);
    setError(null);
    setSelectedSentence(null);
    setShowComparison(false);
    if (textareaRef.current) textareaRef.current.focus();
  };

  const handleSentenceClick = (sentence: SentenceAnalysis) => {
    setSelectedSentence(prev => 
      prev?.text === sentence.text ? null : sentence
    );
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          handleDetect();
        } else if (e.key === 'Enter' && e.shiftKey) {
          e.preventDefault();
          handleHumanize();
        } else if (e.key === 'v' && e.shiftKey) {
          // Allow default paste
        }
      }
      // D-pad scroll
      if (document.activeElement?.tagName !== 'TEXTAREA' && document.activeElement?.tagName !== 'INPUT') {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          window.scrollBy({ top: 200, behavior: 'smooth' });
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          window.scrollBy({ top: -200, behavior: 'smooth' });
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, text, code]);

  return (
    <div className="app-container">
      <div className="console-frame">
        <div className="content-card">
          <header>
            <h1>Humanizer</h1>
            <p>Detect and refine AI-generated content with precision.</p>
            
            <div className="mode-toggle">
              <button 
                className={mode === 'text' ? 'active' : ''} 
                onClick={() => { setMode('text'); setError(null); }}
              >
                Text
              </button>
              <button 
                className={mode === 'code' ? 'active' : ''} 
                onClick={() => { setMode('code'); setError(null); }}
              >
                Code
              </button>
            </div>

            <div className="shortcuts-hint">
              <span>Ctrl+Enter = Detect</span>
              <span>Ctrl+Shift+Enter = Humanize</span>
            </div>
          </header>

          <main>
            <div className="input-group">
              <div className="textarea-wrapper">
                {mode === 'text' ? (
                  <textarea
                    ref={textareaRef}
                    placeholder="Paste your text here..."
                    value={text}
                    onChange={(e) => { setText(e.target.value); handleTyping(); }}
                    rows={8}
                  />
                ) : (
                  <textarea
                    ref={textareaRef}
                    className="code-input"
                    placeholder="Paste your code here..."
                    value={code}
                    onChange={(e) => { setCode(e.target.value); handleTyping(); }}
                    rows={12}
                  />
                )}
                <div className="textarea-footer">
                  <div className="input-stats">
                    <span className="stat">
                      <span className="stat-icon">Aa</span>
                      <span className="stat-value">{wordCount}</span>
                      <span className="stat-label">words</span>
                    </span>
                    <span className="stat">
                      <span className="stat-icon">#</span>
                      <span className="stat-value">{charCount}</span>
                      <span className="stat-label">chars</span>
                    </span>
                    {mode === 'text' && (
                      <span className="stat">
                        <span className="stat-icon">.</span>
                        <span className="stat-value">{sentenceCount}</span>
                        <span className="stat-label">sentences</span>
                      </span>
                    )}
                    {isTyping && <span className="typing-indicator">typing...</span>}
                  </div>
                  <div className="input-actions">
                    <button className="btn-icon" onClick={handlePaste} title="Paste from clipboard">
                      {pasteStatus === 'pasted' ? 'OK!' : 'PASTE'}
                    </button>
                    <button className="btn-icon btn-clear" onClick={handleClear} title="Clear input">
                      CLEAR
                    </button>
                  </div>
                </div>
              </div>

              <div className="actions">
                <button 
                  className="btn-primary" 
                  onClick={handleDetect} 
                  disabled={loading || humanizing}
                >
                  {loading ? '...' : 'DETECT'}
                </button>
                <button 
                  className="btn-secondary" 
                  onClick={handleHumanize} 
                  disabled={loading || humanizing}
                >
                  {humanizing ? '...' : 'REFINE'}
                </button>
              </div>
            </div>

            {error && <div className="error-alert">{error}</div>}

            <div className="results-grid" ref={resultsRef}>
              {result && (
                <div className="result-card fade-in">
                  <div className="score-header">
                    <span className="score-label">{mode === 'code' ? 'CODE AI SCORE' : 'OVERALL AI %'}</span>
                    <span className="score-value">{result.percentage}%</span>
                  </div>
                  
                  {detailedResult && mode === 'text' ? (
                    <div className="heatmap-container">
                      {detailedResult.sentences.map((s, i) => (
                        <span
                          key={i}
                          className={`heatmap-sentence ${selectedSentence?.text === s.text ? 'selected' : ''}`}
                          style={{
                            backgroundColor: getHeatmapColor(s.percentage),
                            color: '#000',
                            padding: '0 4px',
                          }}
                          onMouseEnter={() => setHoveredSentence(s)}
                          onMouseLeave={() => setHoveredSentence(null)}
                          onClick={() => handleSentenceClick(s)}
                        >
                          {s.text}{' '}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="result-text">{result.reasoning}</p>
                  )}

                  {hoveredSentence && mode === 'text' && !selectedSentence && (
                    <div className="sentence-tooltip fade-in">
                      <div className="tooltip-header">
                        <span className="tooltip-score">{hoveredSentence.percentage}%</span>
                        <span className="tooltip-label">AI PROBABILITY</span>
                      </div>
                      <p className="tooltip-reasoning">{hoveredSentence.reasoning}</p>
                    </div>
                  )}

                  {selectedSentence && mode === 'text' && (
                    <div className="sentence-tooltip selected-tooltip fade-in">
                      <div className="tooltip-header">
                        <span className="tooltip-score">{selectedSentence.percentage}%</span>
                        <span className="tooltip-label">LOCKED</span>
                        <button className="btn-text" onClick={() => setSelectedSentence(null)}>UNLOCK</button>
                      </div>
                      <p className="tooltip-reasoning">{selectedSentence.reasoning}</p>
                    </div>
                  )}
                </div>
              )}

              {humanizeResult && mode === 'text' && (
                <div className="result-card fade-in">
                  <div className="score-header">
                    <span className="score-label">
                      {showComparison ? 'BEFORE / AFTER' : 'HUMANIZED TEXT'}
                    </span>
                    <div className="result-actions">
                      <button 
                        className="btn-text" 
                        onClick={() => handleCopy(humanizeResult.humanizedText)}
                      >
                        {clipboardStatus === 'copied' ? 'COPIED!' : 'COPY'}
                      </button>
                      <button 
                        className="btn-text" 
                        onClick={() => setShowComparison(!showComparison)}
                      >
                        {showComparison ? 'SIMPLE' : 'COMPARE'}
                      </button>
                    </div>
                  </div>

                  {showComparison ? (
                    <div className="comparison-view">
                      <div className="comparison-panel">
                        <div className="comparison-label">ORIGINAL</div>
                        <div className="comparison-text original-text">{text}</div>
                      </div>
                      <div className="comparison-divider">{'>>>'}</div>
                      <div className="comparison-panel">
                        <div className="comparison-label">HUMANIZED</div>
                        <div className="comparison-text humanized-text">{humanizeResult.humanizedText}</div>
                      </div>
                    </div>
                  ) : (
                    <div className="humanized-box">
                      {humanizeResult.humanizedText}
                    </div>
                  )}
                  <p className="explanation-text">{humanizeResult.explanation}</p>
                </div>
              )}

              {codeResult && mode === 'code' && (
                <div className="result-card fade-in">
                  <div className="score-header">
                    <span className="score-label">HUMANIZED CODE</span>
                    <button 
                      className="btn-text" 
                      onClick={() => handleCopy(codeResult.humanizedCode)}
                    >
                      {clipboardStatus === 'copied' ? 'COPIED!' : 'COPY'}
                    </button>
                  </div>
                  <pre className="code-box">
                    <code>{codeResult.humanizedCode}</code>
                  </pre>
                  <p className="explanation-text">{codeResult.explanation}</p>
                </div>
              )}
            </div>
          </main>
        </div>
        
        <div className="console-controls">
          <div className="d-pad">
            <div className="d-pad-up" title="Scroll up" onClick={() => window.scrollBy({ top: -300, behavior: 'smooth' })}></div>
            <div className="d-pad-down" title="Scroll down" onClick={() => window.scrollBy({ top: 300, behavior: 'smooth' })}></div>
            <div className="d-pad-left" title="Previous mode" onClick={() => setMode(mode === 'text' ? 'code' : 'text')}></div>
            <div className="d-pad-right" title="Next mode" onClick={() => setMode(mode === 'text' ? 'code' : 'text')}></div>
            <div className="d-pad-center" title="Scroll to top" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}></div>
          </div>
          
          <div className="center-controls">
            <div className="console-brand">PIXEL-CORE 3000</div>
            <div className="start-select">
              <div className="select-btn" title="Toggle comparison" onClick={() => setShowComparison(!showComparison)}><span>SELECT</span></div>
              <div className="start-btn" title="Clear all" onClick={handleClear}><span>START</span></div>
            </div>
          </div>

          <div className="action-buttons">
            <div 
              className={`button-b ${humanizing ? 'pressed' : ''}`} 
              onClick={handleHumanize}
              title="Humanize (Ctrl+Shift+Enter)"
            >
              B
            </div>
            <div 
              className={`button-a ${loading ? 'pressed' : ''}`} 
              onClick={handleDetect}
              title="Detect (Ctrl+Enter)"
            >
              A
            </div>
          </div>
        </div>
        <div className="console-footer-details">
          <div className="speaker-grill"></div>
          <div className="speaker-grill"></div>
          <div className="speaker-grill"></div>
        </div>
      </div>
    </div>
  );
}

export default App;
