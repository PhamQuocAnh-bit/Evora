//! 14/12/2026: hạng mục trong hồ sơ / báo giá là THỨ công ty cung cấp, không phải việc phải làm.
//! Khi lập kế hoạch, mỗi hạng mục được chia thành các công việc theo luật trong `work_rules.txt`. Chỉ là gợi ý – QLSK sửa rồi mới lưu.

use std::sync::LazyLock;

use chrono::{DateTime, Duration, Utc};

struct Rule {
    /// Mỗi phương án là các cụm từ phải có đủ ("a + b"); `true` = tên phải bắt đầu bằng cụm đó
    any_of: Vec<Vec<(bool, String)>>,
    steps: Vec<WorkStep>,
}

pub(super) struct WorkStep {
    title: String,
    pub from: i64,
    pub to: i64,
    pub priority: String,
    pub hours: i32,
    /// Nguồn lực là nhà cung cấp / đồ thuê theo báo giá (không thì là nhân sự của công ty)
    pub supplied: bool,
    deliverable: Option<String>,
}

const ONSITE: &str = "@hiện trường";

static RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| parse(include_str!("work_rules.txt")));

/// Chữ thường, bỏ dấu câu, đệm khoảng trắng hai đầu để so theo từ ("led" không khớp "called")
fn words(text: &str) -> String {
    let plain: String = text.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    format!(" {} ", plain.split_whitespace().collect::<Vec<_>>().join(" "))
}

fn parse(source: &str) -> Vec<Rule> {
    let mut rules: Vec<Rule> = Vec::new();
    for line in source.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')) {
        if let Some(keys) = line.strip_prefix('>') {
            let phrase = |key: &str| {
                let key = key.trim();
                if key == "*" || key == ONSITE { (false, key.to_owned()) } else { (key.starts_with('^'), words(key)) }
            };
            rules.push(Rule { any_of: keys.split('|').map(|option| option.split('+').map(phrase).collect()).collect(), steps: Vec::new() });
            continue;
        }
        let cells: Vec<&str> = line.split(" ; ").map(str::trim).collect();
        let [title, from, to, priority, hours, resource, deliverable] = cells[..] else { panic!("work_rules.txt sai định dạng: {line}") };
        let number = |cell: &str| cell.parse::<i64>().unwrap_or_else(|_| panic!("work_rules.txt sai số: {line}"));
        rules.last_mut().expect("công việc phải nằm dưới một luật").steps.push(WorkStep {
            title: title.to_owned(),
            from: number(from),
            to: number(to),
            priority: priority.to_owned(),
            hours: number(hours) as i32,
            supplied: resource == "v",
            deliverable: (deliverable != "-").then(|| deliverable.to_owned()),
        });
    }
    rules
}

impl Rule {
    fn matches(&self, name: &str, section: &str) -> bool {
        self.any_of.iter().any(|all| {
            all.iter().all(|(prefix, phrase)| match phrase.as_str() {
                "*" => true,
                ONSITE => section.contains(" hiện trường "),
                _ if *prefix => name.starts_with(phrase.as_str()),
                _ => name.contains(phrase.as_str()),
            })
        })
    }
}

impl WorkStep {
    pub fn title(&self, item: &str) -> String {
        capitalize(&fill(&self.title, item)).chars().take(200).collect()
    }
    pub fn deliverable(&self, item: &str) -> Option<String> {
        self.deliverable.as_deref().map(|d| capitalize(&fill(d, item)).chars().take(200).collect())
    }
}

fn fill(text: &str, item: &str) -> String {
    let item = item.trim();
    text.replace("{X}", item).replace("{x}", &mid_sentence(item))
}

fn capitalize(text: &str) -> String {
    let mut chars = text.chars();
    chars.next().map(|c| c.to_uppercase().chain(chars).collect()).unwrap_or_default()
}

/// Tên hạng mục đặt giữa câu: "Sân khấu" → "sân khấu"; giữ nguyên viết tắt và tên riêng ("MC", "KOL / KOC", "Key Visual")
fn mid_sentence(item: &str) -> String {
    let mut parts = item.split_whitespace();
    let acronym = |w: &str| w.chars().filter(|c| c.is_alphabetic()).count() > 1 && w.to_uppercase() == w;
    let (first, second) = (parts.next().unwrap_or_default(), parts.next().unwrap_or_default());
    let proper = second.chars().next().is_some_and(char::is_uppercase) && !acronym(second);
    if acronym(first) || proper {
        return item.to_owned();
    }
    let mut chars = item.chars();
    chars.next().map(|c| c.to_lowercase().chain(chars).collect()).unwrap_or_default()
}

/// Các việc phải làm để cung cấp một hạng mục; `section` = mục báo giá / phần của hồ sơ chứa hạng mục. Luôn có ít nhất một việc.
pub(super) fn work_steps(item: &str, section: &str) -> &'static [WorkStep] {
    let (name, section) = (words(item), words(section));
    RULES.iter().find(|r| r.matches(&name, &section)).map(|r| r.steps.as_slice()).unwrap_or_default()
}

/// Đổi mốc ngày của công việc thành thời gian thật theo ngày tổ chức
pub(super) struct Schedule {
    anchor: DateTime<Utc>,
    event_end: DateTime<Utc>,
    /// Thời gian thực có trước sự kiện và số ngày kế hoạch cần; thiếu thời gian thì dồn lại theo tỉ lệ, giữ đúng thứ tự trước sau
    lead: Duration,
    needed: i64,
}

impl Schedule {
    /// `needed`: việc sớm nhất bắt đầu trước ngày tổ chức bao nhiêu ngày
    pub fn new(start: Option<DateTime<Utc>>, end: Option<DateTime<Utc>>, now: DateTime<Utc>, needed: i64) -> Self {
        let anchor = start.unwrap_or(now + Duration::days(30));
        let event_end = end.filter(|e| *e >= anchor).unwrap_or(anchor + Duration::hours(8));
        Self { anchor, event_end, lead: (anchor - now).max(Duration::zero()), needed: needed.max(2) }
    }

    /// Thời điểm `day` ngày trước sự kiện (day < 0). Ngày áp chót (-1) luôn chừa lại cho lắp đặt, tổng duyệt
    fn before(&self, day: i64) -> DateTime<Utc> {
        if self.lead >= Duration::days(self.needed) {
            return self.anchor + Duration::days(day);
        }
        let last = Duration::days(1).min(self.lead / 4);
        let share = (-day - 1).max(0) as f64 / (self.needed - 1) as f64;
        let room = (self.lead - last).num_seconds() as f64;
        (self.anchor - last - Duration::seconds((room * share) as i64)).max(self.anchor - self.lead)
    }

    pub fn window(&self, from: i64, to: i64) -> (DateTime<Utc>, DateTime<Utc>) {
        let start = match from {
            0 => self.anchor,
            d if d < 0 => self.before(d),
            d => self.event_end + Duration::days(d - 1),
        };
        let due = match to {
            0 => self.event_end,
            // Việc của ngày áp chót xong trước giờ tổ chức
            -1 if from == -1 => self.anchor,
            d if d < 0 => self.before(d),
            d => self.event_end + Duration::days(d),
        };
        (start, due.max(start))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn titles(item: &str, section: &str) -> Vec<String> {
        work_steps(item, section).iter().map(|s| s.title(item)).collect()
    }

    #[test]
    fn rules_file_is_well_formed() {
        assert!(RULES.len() > 40);
        for rule in RULES.iter() {
            assert!(!rule.steps.is_empty(), "luật {:?} chưa có công việc", rule.any_of);
            for s in &rule.steps {
                assert!(s.from <= s.to && s.from >= -60 && s.to <= 14, "{}", s.title);
                assert!((s.from < 0) == (s.to < 0) && (s.from == 0) == (s.to == 0), "một việc chỉ thuộc trước, trong hoặc sau sự kiện: {}", s.title);
                assert!(s.from != s.to || [-1, 0, 1].contains(&s.from), "{}", s.title);
                assert!(["low", "medium", "high"].contains(&s.priority.as_str()) && s.hours > 0, "{}", s.title);
            }
            assert!(rule.steps.windows(2).all(|w| w[0].from <= w[1].from), "việc xếp theo thời gian: {}", rule.steps[0].title);
        }
        assert!(RULES.last().unwrap().matches(" bất kỳ ", " "), "luật cuối nhận mọi hạng mục");
    }

    #[test]
    fn supplied_items_become_the_work_needed_to_deliver_them() {
        assert_eq!(titles("Sân khấu", ""), ["Chốt thiết kế, đặt thi công sân khấu", "Thi công, lắp đặt sân khấu"]);
        assert_eq!(titles("MC", ""), ["Chọn và ký hợp đồng MC", "Duyệt lời dẫn với MC"]);
        assert_eq!(titles("Thuê địa điểm tổ chức", "")[0], "Khảo sát và chốt địa điểm");
        assert_eq!(titles("Key Visual đồng bộ", "")[0], "Thực hiện Key Visual đồng bộ");
        assert_eq!(titles("Màn LED P3.9", "")[0], "Đặt thuê màn LED P3.9");
        assert_eq!(titles("Món lạ", "Khác")[0], "Chốt yêu cầu và đặt món lạ");
        assert_eq!(titles("Món lạ", "Vận hành hiện trường").last().unwrap(), "Thực hiện tại sự kiện: món lạ");
        // Tên dễ nhầm: khớp theo từ và theo thứ tự luật
        let first = |item: &str| titles(item, "")[0].clone();
        assert!(first("Kịch bản MC").starts_with("Soạn kịch bản MC"));
        assert!(first("Trang trí hoa tươi, bàn tiệc").starts_with("Chốt thiết kế"));
        assert!(first("Âm thanh, ánh sáng gala tối").starts_with("Đặt thuê"));
        assert!(first("Đạo diễn chương trình & kịch bản").starts_with("Phân công"));
        assert!(first("Hồ sơ PCCC, an ninh").starts_with("Chuẩn bị giấy tờ"));
        assert!(!first("Thuê xe 45 chỗ").contains("địa điểm"));
        assert_eq!(titles("Giám sát chất lượng thi công", ""), ["Giám sát chất lượng thi công"], "tên đã là công việc thì giữ nguyên");
    }

    #[test]
    fn schedule_keeps_order_when_time_is_short() {
        let now = Utc::now();
        for days in [40, 20, 5, 1] {
            let start = now + Duration::days(days);
            let s = Schedule::new(Some(start), Some(start + Duration::hours(4)), now, 35);
            let (book, check, install) = (s.window(-35, -26), s.window(-5, -2), s.window(-1, -1));
            assert!(book.0 >= now && book.0 < book.1 && book.1 <= check.0 && check.0 < check.1 && check.1 <= install.0 && install.0 < install.1, "còn {days} ngày");
            assert_eq!(install.1, start);
            assert_eq!(s.window(0, 0), (start, start + Duration::hours(4)));
            assert_eq!(s.window(1, 1).0, start + Duration::hours(4));
        }
        let far = now + Duration::days(60);
        assert_eq!(Schedule::new(Some(far), None, now, 35).window(-14, -8), (far - Duration::days(14), far - Duration::days(8)));
    }
}
