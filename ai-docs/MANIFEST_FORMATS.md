# Formats de manifeste acceptés

Ce document liste les en-têtes que l'application accepte pour un manifeste (.xlsx), page
Acheminements. Un fichier qui ne correspond à aucun de ces formats est **bloqué** avant le
découpage.

Source : `tyaybi_front/src/utils/validateManifest.js` (liste `SCHEMAS`).

---

## 1. Structure du fichier

| Ligne | Contenu attendu (colonne A) | Exemple |
|---|---|---|
| 1 | `MAWB <numéro>` | `MAWB 607-52812815` |
| 2 | `<N>Pcs <W>kg Currency:<DEVISE>` | `71Pcs 412kg Currency:USD`, `64Pcs 1641,50kg Currency:MAD` |
| 3 | `<P> Positions` | `173 Positions` |
| 4 | Ligne de séparation (peut rester vide) | |
| 5 | **Les en-têtes** (voir les formats ci-dessous) | |
| 6 et + | Les lignes de données | |

- Ligne 2 : le poids peut avoir des décimales avec une virgule ou un point (`1641,50kg`,
  `1641.50kg`), mais pas de séparateur de milliers (`1,641kg` est bloqué). Une faute de frappe
  dans « Currency » est acceptée (`Currencu`, `Curency`).
- Les en-têtes doivent être **en ligne 5**. S'ils sont en ligne 4 ou 6, le fichier est bloqué
  (une ligne manque ou est en trop au-dessus).
- La colonne **Currency** de chaque ligne de données doit être `MAD` ou `USD`. La lecture
  s'arrête à la première ligne qui n'a pas `MAD` ou `USD` : tout ce qui est en dessous est ignoré.

---

## 2. Les 5 formats acceptés

Les colonnes doivent être **dans cet ordre exact**, en commençant par la colonne A.

### Format 1 : Standard (TEMU)

| A | B | C | D | E | F | G | H | I | J | K | L | M |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Currency | Waybill Number | Description of Goods | Pieces | Value | Receiver City | Contact | Receiver Name | Company | Phone | Weight | Carton or bag N° | hs Code |

### Format 2 : AliExpress

| A | B | C | D | E | F | G | H | I | J | K | L | M | N |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Currency | Waybill Number | Description of Goods | Pieces | Value | Receiver City | Contact | Receiver Name | Shipper Company | Phone | Weight | Carton or bag N° | HSCODE | HAWB |

Différences avec le Standard : **I = « Shipper Company »** et une colonne **N = « HAWB »** en plus.
Le téléphone n'est pas contrôlé (format international `00212…` normal pour AliExpress).

### Format 3 : AliExpress (Tel destinataire)

| A | B | C | D | E | F | G | H | I | J | K | L | M |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Currency | Waybill Number | Description of Goods | Pieces | Value | Receiver City | Contact | Receiver Name | Company | Tel destinataire | Weight | Carton or bag N° | HSCODE |

Différence avec le Standard : **J = « Tel destinataire »** au lieu de « Phone ».
Le téléphone n'est pas contrôlé.

### Format 4 : Standard avec « Phone » à la place de « Receiver Name »

| A | B | C | D | E | F | G | H | I | J | K | L | M |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Currency | Waybill Number | Description of Goods | Pieces | Value | Receiver City | Contact | **Phone** | Company | Phone | Weight | Carton or bag N° | hs Code |

Même fichier que le Standard, mais la colonne H (le nom du destinataire) est intitulée « Phone ».
« Phone » apparaît donc deux fois : H = le nom, J = le vrai téléphone.

### Format 5 : Connote

| A | B | C | D | E | F | G | H | I | J | K | L | M | N |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Currency | Connote # | Sender Ref. | Piece Goods Descriptions | Piece | Value | Receiver Town | Contact | Receiver | Sender | Phone | Weight | Bag Number | HS Code |

Attention : ce format a une colonne de plus que le Standard (**C = « Sender Ref. »** et
**J = « Sender »**).

**Connote Skynet (sans « Sender »)** : accepté. Si la colonne « Sender » manque et que
« Phone » suit directement « Receiver », l'application ajoute la colonne « Sender » entre les
deux et la remplit avec « YuCan ». La correction est faite sur une copie en mémoire : le
fichier dans PARTAGE n'est jamais modifié. Un message bleu sur la carte l'indique.

| A | B | C | D | E | F | G | H | I | J | K | L | M |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Currency | Connote # | Sender Ref. | Piece Goods Descriptions | Piece | Value | Receiver Town | Contact | Receiver | Phone | Weight | Bag Number | HS Code |

Si « Sender Ref. » (C) manque, toutes les colonnes suivantes sont décalées et le fichier est
bloqué.

---

## 3. Ce qui est toléré dans les en-têtes

| Toléré | Exemple accepté |
|---|---|
| Majuscules / minuscules | `PIECES`, `pieces`, `Pieces` |
| Espaces en trop au début, à la fin ou au milieu | ` Pieces `, `Receiver  City` |
| Points et virgules | `Sender Ref.`, `Sender Ref,`, `Sender Ref` |
| Colonne HS écrite avec ou sans espace | `hs Code`, `hsCode`, `HSCODE`, `HS CODE` (tous équivalents, dans tous les formats) |
| Colonne **Receiver Address** en plus, à n'importe quelle position | `Receiver Address`, `Receiver Address1`, `Receiver Adress` |
| Colonnes en plus **après la dernière colonne** du format | Avertissement seulement, pas de blocage |

---

## 4. Ce qui bloque

- Un en-tête **renommé** autrement que ci-dessus. Exemples : `Waybill No`, `Qty`, `Name`, `Tel`
  (sauf « Tel destinataire » en J du format 3).
- Les symboles doivent être présents : `Connote #` (avec `#`), `Carton or bag N°` (avec `N°`).
  Pour ces colonnes, l'outil de découpage lit l'en-tête tel quel : une écriture différente
  ferait lire les mauvaises colonnes.
- Une colonne **manquante**, **en trop au milieu** ou **dans le mauvais ordre** : toutes les
  colonnes suivantes sont décalées.
- En-têtes ailleurs qu'en ligne 5.
- Lignes 1 à 3 qui ne suivent pas les modèles du tableau de la section 1.

Le message d'erreur indique la cellule exacte, ce qui était attendu et ce qui a été trouvé, par
exemple : `Cellule J5 : attendu « Sender » (format Connote), trouvé « Phone »`.

---

## 5. Contrôles sur les données (après les en-têtes)

Pour information, ce qui est vérifié ligne par ligne une fois les en-têtes acceptés :

| Contrôle | Règle | Peut bloquer ? |
|---|---|---|
| HS Code | 6 à 10 chiffres (points et espaces ignorés : `3304.99.10` accepté) | Oui, si plus de 10 % des lignes (et au moins 10 lignes) |
| Phone | 9–10 chiffres ; `212…`, `00212…`, `+212…`, tirets et espaces acceptés | **Non**, avertissement seulement |
| Pieces / Value / Weight | Nombres positifs ; une valeur illisible (`#****`, `11,5,451`) bloque | Oui |
| Waybill, Description, City, Receiver, Company, Carton | Non vides | Oui, si plus de 10 % des lignes (et au moins 10 lignes) |
| Positions (ligne 3) vs nombre de Waybills distincts | Écart ≤ 5 (ou ≤ 1 % si plus grand) : avertissement ; au-delà : blocage | Oui |
| Pcs (ligne 2) vs nombre de cartons distincts | **Non contrôlé** | Non |
| Lignes entièrement dupliquées | Signalées | Non, avertissement seulement |
