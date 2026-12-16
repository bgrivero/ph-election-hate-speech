# Beyond the Binary: Political Topics and Hate Speech in Philippine Social Media

Interactive data-storytelling website for our CSCI 161.03 computational social science study by Justin Bon M. Dela Cruz and Bryce Geryk P. Rivero.

## Overview

Using label-blind BERTopic clustering (`paraphrase-multilingual-MiniLM-L12-v2`, UMAP, and HDBSCAN), Monroe Fightin' Words log-odds, bounded n-gram analysis, and Tagalog named-entity recognition (`calamanCy`), this project examines **17,596 cleaned tweets** from the 2016 Philippine presidential election (`jcblaise/hatespeech_filipino`, citing Cabasag et al., 2019).

### Key Interactive Features
- **Cluster Map**: Explore all 17,596 privacy-masked tweets (`[USER]` / `[URL]`), filter by theme, Hate / Non-Hate label, citizen vs. news-like posts, or top c-TF-IDF terms.
- **Hate Spectrum & Topic Comparator**: Compare hate-label shares across 21 interpretable political topics (`1.6%` to `77.2%`) with candidate spotlights.
- **News Filter Scrubber**: Animate the shift from all tweets (`46.87%` hate) to citizen-only tweets (`56.10%` hate) as 5,598 news-like posts are removed.
- **Language Explorer & Word Tracker**: Inspect within-topic unigrams, bigrams, trigrams, and track 1,278 words across all 21 topics.
- **Interactive Playground**: Play *Cluster Detective*, *Hate or Non-Hate?*, and *Tweet Lab*.
- **Named Entities**: Inspect `calamanCy` entity distributions, topic drivers, and Taglish NER failure modes.

## Local Preview

```sh
python -m http.server 8765
```

Then open `http://localhost:8765`.
