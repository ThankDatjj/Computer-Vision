# Manual Market Price Dataset

Use `manual_market_prices.csv` to record prices you have checked manually. The CSV is a data-entry template; the backend does not read it yet.

## Entry rules

- Add one row for each observed product price. Record multiple listings for the same model as separate rows.
- Keep `product_name`, `category`, and `price_vnd` filled in. Use the category names from the product form.
- Enter `price_vnd` as digits only, without currency symbols or thousands separators, for example `1250000`.
- Use a consistent `condition` value such as `new`, `like_new`, `good`, `fair`, or `poor`.
- Set `price_type` to `listed` for an asking price or `sold` for a confirmed sale price.
- Set `source` to a short label such as `manual`, `Shopee`, or the shop name. `source_url` can be left empty when there is no reliable link.
- Enter `checked_at` as `YYYY-MM-DD`. Put extra context in `notes`, such as included accessories or visible damage.
- Save the CSV as UTF-8 and keep the header row unchanged.

The dataset starts empty intentionally; enter prices you have verified rather than relying on sample values.