import React, { useRef, useEffect } from 'react';
import { useEthiopianNameAutocomplete } from '../../hooks/useEthiopianNameAutocomplete';
import { EthiopianNameAutocompleteProps } from './EthiopianNameAutocomplete.types';
import { 
  User, 
  Check, 
  Sparkles, 
  X, 
  Loader2, 
  ChevronDown,
  Flame,
  ShieldAlert
} from 'lucide-react';

export default function EthiopianNameAutocomplete({
  id = 'ethiopian-name-input',
  value,
  onChange,
  onSelect,
  label,
  placeholder = 'e.g. Abebe, Dawit, Selam, Meron...',
  required = false,
  disabled = false,
  genderFilter,
  maxSuggestions = 8,
  debounceMs = 60,
  className = '',
  inputClassName = '',
  dropdownClassName = '',
  error,
  helperText,
  showGenderBadge = true,
  showPopularityBadge = true,
  allowManualEntry = true,
  extractActiveToken = false,
  suggestFullNames = true,
  leftIcon,
  theme = 'cbe',
  ...rest
}: EthiopianNameAutocompleteProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = `${id}-listbox`;

  const {
    query,
    suggestions,
    fullNameSuggestions,
    isLoading,
    isOpen,
    setIsOpen,
    highlightedIndex,
    setHighlightedIndex,
    handleInputChange,
    handleSelect,
    clear,
    handleKeyDown,
    searchTerm,
    handleOpenDropdown
  } = useEthiopianNameAutocomplete({
    initialValue: value,
    maxSuggestions,
    genderFilter,
    debounceMs,
    onSelect,
    onChange,
    extractActiveToken,
    suggestFullNames
  });

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [setIsOpen]);

  // Render highlighted text matching query characters
  const renderHighlightedName = (name: string, highlightRanges: [number, number][]) => {
    if (!highlightRanges || highlightRanges.length === 0) {
      return <span>{name}</span>;
    }

    const elements: React.ReactNode[] = [];
    let lastIndex = 0;

    highlightRanges.forEach(([start, end], idx) => {
      if (start > lastIndex) {
        elements.push(
          <span key={`text-${idx}`}>{name.substring(lastIndex, start)}</span>
        );
      }
      elements.push(
        <mark
          key={`mark-${idx}`}
          className="bg-amber-400/20 text-amber-900 font-black rounded px-0.5"
        >
          {name.substring(start, end)}
        </mark>
      );
      lastIndex = end;
    });

    if (lastIndex < name.length) {
      elements.push(
        <span key={`text-end`}>{name.substring(lastIndex)}</span>
      );
    }

    return <>{elements}</>;
  };

  // Styling by theme
  const getThemeStyles = () => {
    if (theme === 'dark') {
      return {
        inputBox: 'bg-slate-900 border-slate-700 focus-within:border-amber-400 focus-within:ring-1 focus-within:ring-amber-400/50',
        input: 'text-white placeholder-slate-500',
        dropdown: 'bg-slate-900 border-slate-700 shadow-2xl text-slate-200',
        itemHover: 'hover:bg-slate-800 focus:bg-slate-800',
        itemActive: 'bg-amber-400/10 text-amber-300 border-l-2 border-amber-400',
        label: 'text-slate-300 font-semibold',
        helper: 'text-slate-400'
      };
    }
    // Default CBE Gold & White Theme
    return {
      inputBox: 'bg-slate-50 border-slate-200 focus-within:bg-white focus-within:border-[#7b1fa2] focus-within:ring-2 focus-within:ring-[#7b1fa2]/15',
      input: 'text-slate-900 placeholder-slate-400',
      dropdown: 'bg-white border-slate-200 shadow-xl text-slate-800',
      itemHover: 'hover:bg-purple-50/80',
      itemActive: 'bg-purple-50 text-[#7b1fa2] border-l-2 border-[#7b1fa2] font-semibold',
      label: 'text-slate-700 font-bold',
      helper: 'text-slate-500'
    };
  };

  const themeStyles = getThemeStyles();

  return (
    <div id={`${id}-wrapper`} ref={containerRef} className={`relative w-full ${className}`}>
      {label && (
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <label htmlFor={id} className={`text-xs uppercase tracking-wider truncate ${themeStyles.label}`}>
            {label} {required && <span className="text-rose-500 font-bold">*</span>}
          </label>
          <span className="text-[10px] text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full border border-purple-100 inline-flex items-center gap-1 font-semibold whitespace-nowrap shrink-0">
            <Sparkles className="w-2.5 h-2.5 text-[#dfa04c] shrink-0" />
            <span>Suggestions</span>
          </span>
        </div>
      )}

      {/* Flex input container guarantees zero text clipping or overlap with icons */}
      <div
        className={`flex items-center gap-2 w-full rounded-xl border px-3 transition duration-150 ${themeStyles.inputBox} ${
          error ? 'border-rose-400 focus-within:border-rose-500 focus-within:ring-rose-200' : ''
        }`}
      >
        <div className="flex items-center shrink-0 pointer-events-none text-purple-700/70">
          {leftIcon ? leftIcon : <User className="w-4 h-4" />}
        </div>

        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={
            isOpen && highlightedIndex >= 0 && suggestions[highlightedIndex]
              ? `${id}-option-${highlightedIndex}`
              : undefined
          }
          value={query}
          onChange={handleInputChange}
          onFocus={handleOpenDropdown}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="words"
          data-form-type="other"
          spellCheck="false"
          className={`flex-1 min-w-0 bg-transparent py-3 text-sm font-medium outline-none ${themeStyles.input} ${inputClassName}`}
          {...rest}
        />

        {/* Right side controls (Spinner, Clear, Dropdown indicator) */}
        <div className="flex items-center gap-0.5 shrink-0">
          {isLoading && (
            <Loader2 className="w-3.5 h-3.5 text-purple-600 animate-spin mr-0.5" />
          )}

          {query && !disabled && (
            <button
              id={`${id}-btn-clear`}
              type="button"
              onClick={clear}
              className="p-1 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition cursor-pointer"
              title="Clear input"
              aria-label="Clear name input"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            id={`${id}-btn-toggle-dropdown`}
            type="button"
            onClick={() => {
              if (!disabled) {
                if (!isOpen) {
                  handleOpenDropdown();
                  inputRef.current?.focus();
                } else {
                  setIsOpen(false);
                }
              }
            }}
            tabIndex={-1}
            className="p-1 text-slate-400 hover:text-slate-600 transition cursor-pointer"
            aria-label="Toggle Ethiopian name suggestions"
          >
            <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-180 text-[#7b1fa2]' : ''}`} />
          </button>
        </div>
      </div>

      {/* Helper text / Error */}
      {error ? (
        <p className="mt-1 text-xs text-rose-500 font-medium flex items-center gap-1">
          <ShieldAlert className="w-3 h-3" />
          {error}
        </p>
      ) : helperText ? (
        <p className={`mt-1 text-xs ${themeStyles.helper}`}>{helperText}</p>
      ) : null}

      {/* Autocomplete Dropdown List (kept compact & non-trapping inside mobile modals) */}
      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          className={`mt-1.5 max-h-48 overflow-y-auto overscroll-contain rounded-2xl border py-1 divide-y divide-slate-100/70 ${themeStyles.dropdown} ${dropdownClassName}`}
        >
          {/* Header info banner */}
          <div className="px-3 py-1.5 text-[11px] font-medium flex items-center justify-between gap-2 text-slate-500 border-b border-slate-100 sticky top-0 bg-white z-10">
            <span className="truncate">
              {searchTerm ? `Matches for "${searchTerm}"` : 'Quick Name Suggestions'}
            </span>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="text-[10px] font-bold text-[#7b1fa2] hover:text-purple-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Hide
            </button>
          </div>

          {/* Full Name Suggestions (First + Father + Grandfather e.g. Leykun Jemaneh Ylma) */}
          {fullNameSuggestions && fullNameSuggestions.length > 0 && (
            <div className="bg-purple-50/40 border-b border-purple-100/60 pb-1">
              <div className="px-3 pt-1.5 pb-1 flex items-center gap-1 text-[10px] font-bold text-purple-800 uppercase tracking-wider">
                <Sparkles className="w-3 h-3 text-[#dfa04c] shrink-0" />
                <span>Full Name Suggestions</span>
              </div>
              {fullNameSuggestions.map((item, idx) => {
                const isSelected = highlightedIndex === idx;
                return (
                  <div
                    key={`fullname-${idx}-${item.fullName}`}
                    id={`${id}-fullname-option-${idx}`}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelect(item)}
                    className={`px-3 py-2 flex items-center justify-between cursor-pointer text-sm transition select-none ${
                      isSelected ? 'bg-purple-100 text-[#7b1fa2] font-bold' : 'hover:bg-purple-100/60 active:bg-purple-100'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded uppercase bg-amber-500/15 text-amber-900 border border-amber-300/40 shrink-0">
                        FULL
                      </span>
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate flex items-center gap-1.5">
                          <span>{item.fullName}</span>
                        </p>
                        <p className="text-[10px] text-purple-700/70 font-medium">
                          {item.firstName} (Self) • {item.fathersName} (Father) • {item.grandfathersName} (Grandfather)
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      {query.toLowerCase() === item.fullName.toLowerCase() && (
                        <Check className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Suggestions List */}
          {suggestions.length > 0 ? (
            suggestions.map((sug, index) => {
              const adjustedIndex = (fullNameSuggestions?.length || 0) + index;
              const isSelected = highlightedIndex === adjustedIndex;
              return (
                <div
                  key={sug.item.id || index}
                  id={`${id}-option-${index}`}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightedIndex(adjustedIndex)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleSelect(sug)}
                  className={`px-3 py-2 flex items-center justify-between cursor-pointer text-sm transition select-none ${themeStyles.itemHover} ${
                    isSelected ? themeStyles.itemActive : ''
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {/* Gender badge indicator */}
                    {showGenderBadge && (
                      <span
                        className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded uppercase flex-shrink-0 ${
                          sug.item.gender === 'male'
                            ? 'bg-blue-50 text-blue-700 border border-blue-100'
                            : sug.item.gender === 'female'
                            ? 'bg-rose-50 text-rose-700 border border-rose-100'
                            : 'bg-purple-50 text-purple-700 border border-purple-100'
                        }`}
                        title={`Gender: ${sug.item.gender || 'Unisex'}`}
                      >
                        {sug.item.gender ? sug.item.gender.charAt(0) : 'U'}
                      </span>
                    )}

                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">
                        {renderHighlightedName(sug.item.name, sug.highlightRanges)}
                      </p>
                      {sug.item.category && (
                        <p className="text-[10px] text-slate-400 font-normal">
                          {sug.item.category}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    {/* Popularity metric badge */}
                    {showPopularityBadge && sug.item.usage_count > 0 && (
                      <span className="text-[10px] font-mono text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200/60 flex items-center gap-1 font-semibold">
                        <Flame className="w-2.5 h-2.5 text-amber-500" />
                        {sug.item.usage_count}
                      </span>
                    )}

                    {/* Exact / Selection mark */}
                    {query.toLowerCase() === sug.item.name.toLowerCase() && (
                      <Check className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                    )}
                  </div>
                </div>
              );
            })
          ) : (!fullNameSuggestions || fullNameSuggestions.length === 0) ? (
            <div className="px-3.5 py-3 text-center text-xs text-slate-500">
              <p className="font-medium text-slate-700">Custom name ready</p>
              {allowManualEntry && query.trim() && (
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="mt-1.5 inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-[#7b1fa2] font-bold text-[11px] transition cursor-pointer"
                >
                  <Check className="w-3 h-3" />
                  <span className="truncate max-w-[200px]">Use &quot;{query.trim()}&quot;</span>
                </button>
              )}
            </div>
          ) : null}

          {/* Footer note informing user that manual entry is always supported */}
          {allowManualEntry && (
            <div className="px-3 py-1.5 bg-slate-50/90 text-[10px] text-slate-500 flex items-center justify-between border-t border-slate-100">
              <span>Manual entry supported</span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="font-semibold text-[#7b1fa2] hover:underline cursor-pointer"
              >
                Done
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
