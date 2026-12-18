# Evaluation Report

**Generated:** 2026-12-17T16:11:23.370Z
**Status:** PASS

## Evaluation Set

- Path: `eval/eval-set.json`
- Revision: 1
- Frozen at: 2026-12-17
- Snapshot SHA-256: `0317f54d5c7eaf207bda70fd55406e657441805c2c1a5c1bee4d7d79f6e49f55`

## Index

- Path: `.data/lancedb`
- Rows: 2000
- Model: `qwen3-embedding-8b` (4096 dimensions)

## Discovery Metrics

| Mode | Precision@10 | Recall@20 | NDCG@10 | MRR |
| --- | ---: | ---: | ---: | ---: |
| lexical | 0.182 | 0.600 | 0.407 | 0.562 |
| semantic | 0.280 | 0.854 | 0.647 | 0.772 |
| hybrid | 0.283 | 0.813 | 0.659 | 0.768 |

Semantic beats lexical on 50 queries; semantic+hybrid win on 47 queries.

## Other Metrics

### Exact Lookups

| Lookup | Total | Correct | Accuracy |
| --- | ---: | ---: | ---: |
| Title | 6 | 6 | 1.000 |
| ISBN | 9 | 9 | 1.000 |
| Combined | 15 | 15 | 1.000 |

### Author Lookups

Passed 5/5 author lookups.

### Similar Books

- Seeds: 10
- Results checked: 497
- Duplicate editions: 0
- Source work leaks: 0

## Threshold Checks

| Check | Status | Actual | Expected | Description | Details |
| --- | --- | ---: | ---: | --- | --- |
| hybrid_ndcg10_gain | PASS | 0.251 | 0.100 | Hybrid NDCG@10 must be at least lexical NDCG@10 + 0.1 | hybrid=0.659, lexical=0.407 |
| hybrid_not_below_semantic | PASS | 0.659 | 0.647 | Hybrid NDCG@10 must not underperform semantic-only NDCG@10 | hybrid=0.659, semantic=0.647 |
| semantic_contribution | PASS | 47.000 | >= 1 | At least one discovery scenario must be won with semantic retrieval (semantic and hybrid beat lexical) | semantic beats lexical on 50 queries; semantic+hybrid win on 47 |
| exact_title_top1_accuracy | PASS | 1.000 | 1.000 | Exact title lookup top-1 accuracy must be 100% | 6/6 |
| exact_isbn_top1_accuracy | PASS | 1.000 | 1.000 | Exact ISBN lookup top-1 accuracy must be 100% | 9/9 |
| author_lookup_quality | PASS | 1.000 | 1.000 | Author lookups must place intended-author works ahead of unrelated authors | 5/5 author lookups passed |
| similar_duplicate_editions | PASS | 0.000 | <= 0 | Similar-book results must contain zero duplicate editions | source leaks=0 |
| manual_review_completed | PASS | completed | completed | Manual false-positive review must be completed and recorded, including known failures |  |

## Discovery Queries

| ID | Intent | Query | Lexical NDCG@10 | Semantic NDCG@10 | Hybrid NDCG@10 |
| --- | --- | --- | ---: | ---: | ---: |
| discovery-01 | category | a beginner-friendly guide to programming with Python | 0.828 | 0.828 | 0.955 |
| discovery-02 | category | the history of the internet and how Silicon Valley companies grew | 0.285 | 0.814 | 0.814 |
| discovery-03 | category | critical books about big tech, surveillance, and technology's social impact | 0.589 | 1.000 | 0.754 |
| discovery-04 | category | understanding cosmology, the Big Bang, and the scale of the universe | 0.332 | 0.644 | 0.834 |
| discovery-05 | category | evolution by natural selection and the evidence for it | 0.651 | 0.764 | 0.785 |
| discovery-06 | category | how the brain produces consciousness and perception | 0.897 | 0.914 | 0.901 |
| discovery-07 | category | learn calculus from first principles or as a beginner | 0.258 | 0.721 | 0.804 |
| discovery-08 | category | probability and statistics explained clearly, including how numbers can mislead | 0.000 | 0.926 | 0.926 |
| discovery-09 | category | famous theorems and the beauty and history of mathematics | 0.325 | 0.418 | 0.566 |
| discovery-10 | category | dystopian and speculative science fiction about technology and society | 0.266 | 0.000 | 0.000 |
| discovery-11 | category | nineteenth-century classic novels about society, class, and morality | 0.000 | 0.892 | 0.839 |
| discovery-12 | category | coming-of-age stories about young people finding identity and belonging | 0.000 | 0.537 | 0.325 |
| discovery-13 | category | epic fantasy quests with magic, dragons, and a hero's journey | 0.394 | 0.223 | 0.384 |
| discovery-14 | category | fairy tales and portal fantasy adventures for younger readers | 0.000 | 0.000 | 0.163 |
| discovery-15 | category | mythic and urban fantasy about gods, hidden worlds, and old magic | 0.325 | 0.325 | 0.497 |
| discovery-16 | category | classic Agatha Christie murder mysteries with Poirot and Miss Marple | 0.401 | 0.420 | 0.440 |
| discovery-17 | category | hard-boiled detective and noir crime fiction | 0.828 | 1.000 | 1.000 |
| discovery-18 | category | modern psychological suspense and domestic thrillers | 0.687 | 0.840 | 0.773 |
| discovery-19 | category | the history of India from ancient empires to independence | 0.393 | 0.667 | 0.607 |
| discovery-20 | category | the history of Africa, colonialism, and decolonization | 0.667 | 0.837 | 0.847 |
| discovery-21 | category | the history of the United States from the colonies to the modern era | 0.786 | 0.881 | 0.933 |
| discovery-22 | category | stoicism and ancient practical philosophy for modern life | 0.840 | 0.935 | 0.942 |
| discovery-23 | category | existentialism and the philosophical search for meaning | 0.235 | 0.750 | 0.788 |
| discovery-24 | category | logic, language, and analytic philosophy | 0.634 | 0.983 | 1.000 |
| discovery-25 | category | how memory, habits, and decision-making shape human behavior | 0.000 | 0.118 | 0.233 |
| discovery-26 | category | attachment, romantic love, and healing in relationships | 0.515 | 0.325 | 0.479 |
| discovery-27 | category | social psychology, persuasion, and how groups influence behavior | 0.720 | 0.773 | 0.583 |
| discovery-28 | category | starting and scaling a technology startup | 0.515 | 0.773 | 0.886 |
| discovery-29 | category | leadership, management, and building strong organizational culture | 0.440 | 0.768 | 0.845 |
| discovery-30 | category | personal finance and investing for beginners | 0.643 | 0.938 | 0.942 |
| discovery-31 | category | economic inequality, capitalism, and critiques of market economies | 0.750 | 0.907 | 0.953 |
| discovery-32 | category | global development, poverty, and globalization | 0.000 | 0.389 | 0.788 |
| discovery-33 | category | the history of money, finance, and economic crises | 0.714 | 0.773 | 0.840 |
| discovery-34 | category | memoirs of overcoming poverty, trauma, and difficult childhoods | 0.327 | 0.649 | 0.640 |
| discovery-35 | category | biographies of scientists, inventors, and technological visionaries | 0.149 | 0.257 | 0.412 |
| discovery-36 | category | memoirs about illness, grief, and mortality | 0.773 | 0.737 | 0.560 |
| discovery-37 | category | building better habits, focus, and personal productivity | 0.222 | 0.827 | 0.823 |
| discovery-38 | category | mindfulness, happiness, and inner peace | 0.172 | 0.050 | 0.000 |
| discovery-39 | category | creativity, courage, and personal growth | 0.149 | 0.675 | 0.551 |
| discovery-40 | category | literary criticism, close reading, and the craft of writing | 0.318 | 0.840 | 0.773 |
| discovery-41 | category | world literature and classic epics from ancient and modern cultures | 0.061 | 0.246 | 0.128 |
| discovery-42 | category | gothic and supernatural literary classics | 0.840 | 0.644 | 0.633 |
| discovery-43 | category | Romantic and Victorian poetry about nature and imagination | 0.172 | 0.662 | 0.594 |
| discovery-44 | category | modern and confessional poetry about love, identity, and trauma | 0.108 | 0.226 | 0.387 |
| discovery-45 | category | children's poetry and humorous verse for young readers | 0.199 | 0.560 | 0.549 |
| discovery-46 | cross-category | artificial intelligence and the future of humanity | 0.942 | 1.000 | 0.980 |
| discovery-47 | cross-category | behavioral economics and the psychology of irrational decisions | 0.714 | 0.840 | 0.840 |
| discovery-48 | cross-category | political philosophy about justice, liberty, and the limits of the state | 0.819 | 0.827 | 0.801 |
| discovery-49 | cross-category | ecology, biodiversity, and environmental change | 0.052 | 0.149 | 0.000 |
| discovery-50 | cross-category | the cultural and social history of everyday technology and inventions | 0.355 | 0.172 | 0.172 |
| discovery-51 | cross-category | postcolonial and feminist voices on identity, empire, and gender | 0.149 | 0.515 | 0.664 |
| discovery-52 | cross-category | memoirs and accounts of mental illness and neurodivergence | 0.325 | 0.926 | 0.926 |
| discovery-53 | cross-category | scientific revolutions and the history of scientific ideas | 0.312 | 0.845 | 0.800 |
| discovery-54 | cross-category | creativity, design, and innovation in organizations | 0.308 | 0.744 | 0.776 |
| discovery-55 | cross-category | women, gender, and society | 0.325 | 0.604 | 0.670 |
| discovery-56 | missing-book-alternative | a psychological thriller like The Silent Patient with unreliable narrators and domestic secrets | 0.601 | 0.926 | 0.881 |
| discovery-57 | missing-book-alternative | a locked-room murder mystery on a train, like Murder on the Orient Express | 0.000 | 0.894 | 0.892 |
| discovery-58 | missing-book-alternative | an epic fantasy quest like The Fellowship of the Ring across a richly built world | 0.235 | 0.475 | 0.463 |
| discovery-59 | missing-book-alternative | a science-fiction survival story like Project Hail Mary about a lone scientist in space | 0.000 | 0.457 | 0.272 |
| discovery-60 | missing-book-alternative | a practical guide like Deep Work about focus and managing attention in a distracted world | 0.897 | 0.981 | 0.914 |

## Exact Lookup Detail

| ID | Kind | Query | Expected | Top-1 | Status | Passed |
| --- | --- | --- | --- | --- | --- | --- |
| exact-title-01 | title | The Hobbit | ol-OL27482W | ol-OL27482W | matched | PASS |
| exact-title-02 | title | the selfish gene | ol-OL1966488W | ol-OL1966488W | matched | PASS |
| exact-title-03 | title | Godel's proof | ol-OL5567662W | ol-OL5567662W | matched | PASS |
| exact-title-04 | title | The Murder of Roger Ackroyd! | ol-OL471932W | ol-OL471932W | matched | PASS |
| exact-title-05 | title | The Housemaid | ol-OL27729743W | ol-OL27729743W | matched | PASS |
| exact-title-06 | title | a people's history of the united states | ol-OL50283W | ol-OL50283W | matched | PASS |
| exact-isbn-01 | isbn | 061815082X | ol-OL27482W | ol-OL27482W | matched | PASS |
| exact-isbn-02 | isbn | 9780618150823 | ol-OL27482W | ol-OL27482W | matched | PASS |
| exact-isbn-03 | isbn | 0-06-207356-7 | ol-OL471932W | ol-OL471932W | matched | PASS |
| exact-isbn-04 | isbn | 978-0-06-207356-3 | ol-OL471932W | ol-OL471932W | matched | PASS |
| exact-isbn-05 | isbn | 0449448290 | ol-OL675783W | ol-OL675783W | matched | PASS |
| exact-isbn-06 | isbn | 9780449448298 | ol-OL675783W | ol-OL675783W | matched | PASS |
| exact-isbn-07 | isbn | 184407725X | ol-OL3737036W | ol-OL3737036W | matched | PASS |
| exact-isbn-08 | isbn | 9781844077250 | ol-OL3737036W | ol-OL3737036W | matched | PASS |
| exact-isbn-09 | isbn | 9780756405892 | ol-OL8479867W | ol-OL8479867W | matched | PASS |

## Author Lookup Detail

| ID | Query | Intended in Top 5 | Passed | Top 5 |
| --- | --- | ---: | --- | --- |
| exact-author-01 | Agatha Christie | 5 | PASS | ol-OL472215W, ol-OL472011W, ol-OL471895W, ol-OL471509W, ol-OL472526W |
| exact-author-02 | J.R.R. Tolkien | 5 | PASS | ol-OL27495W, ol-OL27479W, ol-OL27506W, ol-OL27466W, ol-OL27482W |
| exact-author-03 | Walter Isaacson | 5 | PASS | ol-OL4288868W, ol-OL17074268W, ol-OL17802920W, ol-OL4288870W, ol-OL16085155W |
| exact-author-04 | Freida McFadden | 5 | PASS | ol-OL21934181W, ol-OL26121595W, ol-OL28954802W, ol-OL42406707W, ol-OL37534151W |
| exact-author-05 | Arthur Conan Doyle | 5 | PASS | ol-OL262460W, ol-OL262454W, ol-OL262421W, ol-OL262505W, ol-OL262477W |

## Similar-Book Detail

| ID | Source | Results | Duplicate editions | Source returned | Passed |
| --- | --- | ---: | ---: | --- | --- |
| similar-01 | ol-OL27482W | 50 | 0 | no | PASS |
| similar-02 | ol-OL8479867W | 50 | 0 | no | PASS |
| similar-03 | ol-OL471932W | 50 | 0 | no | PASS |
| similar-04 | ol-OL27729743W | 50 | 0 | no | PASS |
| similar-05 | ol-OL1966488W | 49 | 0 | no | PASS |
| similar-06 | ol-OL1892617W | 50 | 0 | no | PASS |
| similar-07 | ol-OL2699033W | 49 | 0 | no | PASS |
| similar-08 | ol-OL38501W | 50 | 0 | no | PASS |
| similar-09 | ol-OL17962180W | 49 | 0 | no | PASS |
| similar-10 | ol-OL24348156W | 50 | 0 | no | PASS |

## Manual Review

- Reviewer: implementation agent
- Reviewed at: 2026-12-17
- Completed: yes
- Scope: Top 5 semantic and hybrid results for all 60 discovery queries, with focused inspection of every lowest-NDCG query, explicit grade-0 items, exact lookups, author lookups, and similar-book results.

Reviewed top semantic and hybrid results for all 60 discovery queries after tuning. No explicit grade-0 judged work appeared in the top 5 of either semantic or hybrid results. The review found several unjudged near-misses and known failures: some concept queries retrieve broadly related nonfiction or textbooks instead of the judged popular treatment, and the missing-book Project Hail Mary scenario surfaces astronomy/space nonfiction rather than survival fiction. Tuning changes were limited to hybrid lexical query expansion from top semantic neighbors' subjects, keywords, and early description terms, plus canonical title/first-author deduplication in similar-book results. The frozen evaluation set (revision 1) was not changed.

### False Positives

- discovery-10 — ol-OL137911W — Technopoly: Technology criticism nonfiction ranked first in semantic/hybrid results for a speculative/dystopian science-fiction query; not a fiction match.
- discovery-10 — ol-OL17919031W — New Dark Age: Technology/society nonfiction appeared at rank 5 for the science-fiction query rather than a speculative fiction work.
- discovery-54 — ol-OL3486275W — Good to Great: General management/leadership book ranked highly for creativity and design innovation; only tangentially related.
- discovery-59 — ol-OL2950948W — Pale Blue Dot: Nonfiction astronomy/philosophy appeared in the top 5 for a science-fiction survival alternative query.
- discovery-59 — ol-OL15829966W — Cosmos: Nonfiction astronomy appeared in the top 5 hybrid results for the Project Hail Mary alternative query.

### Known Failures

- discovery-10: Semantic and hybrid NDCG@10 are both 0 because the judged fiction works were not ranked in the top 10; top results are technology-critique nonfiction.
- discovery-14: Semantic NDCG@10 is 0; top results are other Narnia/fairy-tale works that were not among the frozen judged IDs, so series relevance is under-credited.
- discovery-49: Ecology query returns general ecology/biology textbooks and natural-history works that were mostly unjudged; judged titles are not in the top 10.
- discovery-38: Mindfulness/happiness query returns plausible unjudged titles (Contentment, Altered Traits, Slowing Down to the Speed of Life) rather than the frozen judged IDs; hybrid NDCG@10 is 0.
- discovery-59: Missing-book alternative query for Project Hail Mary has no close survival-fiction analogues in the small catalog; astronomy nonfiction and literary fiction fill the top ranks.
- discovery-12: Coming-of-age query surfaces unjudged coming-of-age titles ahead of judged works; lexical retrieval misses the concept entirely.

