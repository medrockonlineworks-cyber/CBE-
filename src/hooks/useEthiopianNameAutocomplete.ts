import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ethiopianNameService } from '../services/ethiopianNameService';
import { 
  EthiopianName, 
  EthiopianNameSearchResult, 
  EthiopianNameGender,
  EthiopianFullNameSuggestion 
} from '../types/ethiopianName';

interface UseEthiopianNameAutocompleteProps {
  initialValue?: string;
  maxSuggestions?: number;
  genderFilter?: EthiopianNameGender;
  debounceMs?: number;
  onSelect?: (name: string, item?: EthiopianName) => void;
  onChange?: (value: string) => void;
  extractActiveToken?: boolean;
  suggestFullNames?: boolean; // Set to true by default to suggest full 3-part names like Leykun Jemaneh Ylma
}

export function useEthiopianNameAutocomplete({
  initialValue = '',
  maxSuggestions = 8,
  genderFilter,
  debounceMs = 100,
  onSelect,
  onChange,
  extractActiveToken = false,
  suggestFullNames = true
}: UseEthiopianNameAutocompleteProps = {}) {
  const [query, setQuery] = useState(initialValue);
  const [suggestions, setSuggestions] = useState<EthiopianNameSearchResult[]>([]);
  const [fullNameSuggestions, setFullNameSuggestions] = useState<EthiopianFullNameSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const requestTokenRef = useRef(0);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestQueryRef = useRef(initialValue);

  const cancelPendingSearch = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    requestTokenRef.current += 1;
  }, []);

  // Determine what query string to send to the search service
  const getSearchTerm = useCallback((rawQuery: string): string => {
    if (!extractActiveToken) return rawQuery.trim();
    const tokens = rawQuery.trimStart().split(/\s+/);
    return tokens[tokens.length - 1] || '';
  }, [extractActiveToken]);

  // Core search function
  const performSearch = useCallback(async (currentQuery: string, token: number) => {
    const term = getSearchTerm(currentQuery);
    setIsLoading(true);

    try {
      // 1. Fetch single name suggestions
      const resultsPromise = ethiopianNameService.searchEthiopianNames(term, maxSuggestions, genderFilter);

      // 2. Fetch full 3-part name suggestions if enabled (e.g. "Leykun Jemaneh Ylma")
      const fullNamesPromise = suggestFullNames
        ? ethiopianNameService.searchEthiopianFullNames(currentQuery, 4)
        : Promise.resolve([]);

      const [results, fullNames] = await Promise.all([resultsPromise, fullNamesPromise]);

      if (token === requestTokenRef.current) {
        setSuggestions(results);
        setFullNameSuggestions(fullNames);
        setHighlightedIndex(-1);
        setIsLoading(false);
      }
    } catch {
      if (token === requestTokenRef.current) {
        setSuggestions([]);
        setFullNameSuggestions([]);
        setIsLoading(false);
      }
    }
  }, [getSearchTerm, maxSuggestions, genderFilter, suggestFullNames]);

  // Cleanup pending debounce timer on unmount
  useEffect(() => {
    return () => {
      cancelPendingSearch();
    };
  }, [cancelPendingSearch]);

  // Trigger search when isOpen becomes true or query changes
  const triggerSearch = useCallback((newQuery: string, immediate = false) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const currentToken = ++requestTokenRef.current;

    if (immediate || debounceMs <= 0) {
      void performSearch(newQuery, currentToken);
      return;
    }

    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      void performSearch(newQuery, currentToken);
    }, debounceMs);
  }, [debounceMs, performSearch]);

  // Synchronize when initialValue changes externally
  useEffect(() => {
    if (initialValue !== undefined && initialValue !== latestQueryRef.current) {
      latestQueryRef.current = initialValue;
      setQuery(initialValue);
      if (isOpen) {
        triggerSearch(initialValue, true);
      } else {
        setSuggestions([]);
        setFullNameSuggestions([]);
      }
    }
    // Intentionally depend only on initialValue to prevent stale re-sync loops
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialValue]);

  // When dropdown opens, immediately load matching or popular suggestions for the latest query
  const handleOpenDropdown = useCallback(() => {
    setIsOpen(true);
    triggerSearch(latestQueryRef.current, true);
  }, [triggerSearch]);

  const closeDropdown = useCallback(() => {
    cancelPendingSearch();
    setIsLoading(false);
    setIsOpen(false);
    setHighlightedIndex(-1);
  }, [cancelPendingSearch]);

  // Listen for genuine database changes to refresh suggestions live (debounced to prevent loops)
  useEffect(() => {
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const handleDbUpdate = () => {
      if (!isOpen) return;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        triggerSearch(latestQueryRef.current, true);
      }, 150);
    };
    window.addEventListener('ethiopian_names_updated', handleDbUpdate);
    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      window.removeEventListener('ethiopian_names_updated', handleDbUpdate);
    };
  }, [isOpen, triggerSearch]);

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement> | string) => {
    const val = typeof e === 'string' ? e : e.target.value;
    latestQueryRef.current = val;
    setQuery(val);
    setIsOpen(true);
    // Clear stale suggestions immediately so unrelated names never flash under new input
    setSuggestions([]);
    setFullNameSuggestions([]);
    setHighlightedIndex(-1);
    onChange?.(val);
    triggerSearch(val, true);
  }, [onChange, triggerSearch]);

  const handleSelect = useCallback((suggestion: EthiopianNameSearchResult | EthiopianName | EthiopianFullNameSuggestion | string) => {
    let selectedName = '';
    let selectedItem: EthiopianName | undefined = undefined;

    if (typeof suggestion === 'string') {
      selectedName = suggestion;
    } else if ('fullName' in suggestion) {
      // It's a full 3-part name suggestion like "Leykun Jemaneh Ylma"
      selectedName = suggestion.fullName;
    } else if ('item' in suggestion) {
      selectedName = suggestion.item.name;
      selectedItem = suggestion.item;
    } else {
      selectedName = suggestion.name;
      selectedItem = suggestion;
    }

    let finalQuery = selectedName;
    if (extractActiveToken && typeof suggestion !== 'string' && !('fullName' in suggestion)) {
      const tokens = latestQueryRef.current.trimStart().split(/\s+/);
      if (tokens.length > 1) {
        tokens[tokens.length - 1] = selectedName;
        finalQuery = tokens.join(' ');
      } else {
        finalQuery = selectedName;
      }
    }

    cancelPendingSearch();
    latestQueryRef.current = finalQuery;
    setQuery(finalQuery);
    setIsLoading(false);
    setIsOpen(false);
    setHighlightedIndex(-1);

    if (selectedItem) {
      void ethiopianNameService.incrementNameUsage(selectedItem.id);
    }

    onSelect?.(finalQuery, selectedItem);
    onChange?.(finalQuery);
  }, [extractActiveToken, cancelPendingSearch, onSelect, onChange]);

  const clear = useCallback(() => {
    cancelPendingSearch();
    latestQueryRef.current = '';
    setQuery('');
    setSuggestions([]);
    setFullNameSuggestions([]);
    setIsLoading(false);
    setIsOpen(false);
    setHighlightedIndex(-1);
    onChange?.('');
  }, [cancelPendingSearch, onChange]);

  // Total selectable items count across full names and individual names
  const totalItemCount = fullNameSuggestions.length + suggestions.length;

  const getItemAtIndex = useCallback((index: number) => {
    if (index < fullNameSuggestions.length) {
      return fullNameSuggestions[index];
    }
    return suggestions[index - fullNameSuggestions.length];
  }, [fullNameSuggestions, suggestions]);

  // Keyboard navigation handler
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (!isOpen || totalItemCount === 0) {
      if (e.key === 'ArrowDown') {
        handleOpenDropdown();
        e.preventDefault();
      } else if (e.key === 'Escape') {
        closeDropdown();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setHighlightedIndex(prev => (prev < totalItemCount - 1 ? prev + 1 : 0));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlightedIndex(prev => (prev > 0 ? prev - 1 : totalItemCount - 1));
        break;
      case 'Enter':
        if (highlightedIndex >= 0 && highlightedIndex < totalItemCount) {
          e.preventDefault();
          const target = getItemAtIndex(highlightedIndex);
          if (target) handleSelect(target);
        } else {
          // Allow form submission or smooth close when user hits Enter with a custom name
          closeDropdown();
        }
        break;
      case 'Escape':
        e.preventDefault();
        closeDropdown();
        break;
      case 'Tab':
        if (highlightedIndex >= 0 && highlightedIndex < totalItemCount) {
          const target = getItemAtIndex(highlightedIndex);
          if (target) handleSelect(target);
        } else {
          closeDropdown();
        }
        break;
      default:
        break;
    }
  }, [isOpen, totalItemCount, highlightedIndex, getItemAtIndex, handleSelect, handleOpenDropdown, closeDropdown]);

  const setIsOpenStable = useCallback((open: boolean) => {
    if (open) {
      setIsOpen(true);
    } else {
      closeDropdown();
    }
  }, [closeDropdown]);

  return {
    query,
    setQuery,
    suggestions,
    fullNameSuggestions,
    isLoading,
    isOpen,
    setIsOpen: setIsOpenStable,
    highlightedIndex,
    setHighlightedIndex,
    handleInputChange,
    handleSelect,
    clear,
    handleKeyDown,
    searchTerm: getSearchTerm(query),
    handleOpenDropdown
  };
}
