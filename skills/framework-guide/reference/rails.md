# Ruby on Rails: rules

Generated from `rules/rails/` by `agent-skills manifest --write`; change the rule files, not this one.

- **rails/no-string-sql** (critical, 7.0+): Never put request values into an SQL string; pass them as hash or placeholder conditions. Fix: Use hash conditions (`where(title: value)`) or placeholders (`where("title LIKE ?", "%#{Book.sanitize_sql_like(value)}%")`); the same holds for `order`, `pluck` and `find_by_sql`. [source](https://guides.rubyonrails.org/active_record_querying.html)
- **rails/enum-positional** (high, 7.0+): Define enums with the positional form, enum :status, [...], not keyword arguments. Fix: Write `enum :status, [:draft, :published]` or `enum :status, { draft: 0, published: 1 }`; options such as `prefix: true` follow as keywords. [source](https://guides.rubyonrails.org/8_0_release_notes.html)
- **rails/params-expect** (medium, 8.0+): Read strong parameters with params.expect, not params.require(...).permit(...). Fix: Replace `params.require(:user).permit(:name, :email)` with `params.expect(user: [:name, :email])`; an array of records is `params.expect(posts: [[:title]])`. [source](https://guides.rubyonrails.org/8_0_release_notes.html)
