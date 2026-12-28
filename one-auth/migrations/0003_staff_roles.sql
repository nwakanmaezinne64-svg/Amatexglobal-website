CREATE TABLE IF NOT EXISTS staff_roles (
  id TEXT PRIMARY KEY, department TEXT NOT NULL, department_name TEXT NOT NULL,
  title TEXT NOT NULL, position_no INTEGER NOT NULL UNIQUE, rank INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_assignments (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  role_id TEXT NOT NULL REFERENCES staff_roles(id), status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked','suspended')),
  appointed_by TEXT NOT NULL REFERENCES users(id), appointed_at INTEGER NOT NULL,
  revoked_by TEXT REFERENCES users(id), revoked_at INTEGER, notes TEXT
);
CREATE INDEX IF NOT EXISTS staff_assignments_user_idx ON staff_assignments(user_id,status);
CREATE INDEX IF NOT EXISTS staff_assignments_role_idx ON staff_assignments(role_id,status);
CREATE TABLE IF NOT EXISTS staff_audit_log (
  id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES users(id),
  target_user_id TEXT REFERENCES users(id), action TEXT NOT NULL,
  role_id TEXT REFERENCES staff_roles(id), details TEXT, created_at INTEGER NOT NULL
);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('administration-1','administration','Administration','Co-Administrator',1,1,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('administration-2','administration','Administration','Deputy Administrator',2,2,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('administration-3','administration','Administration','Executive Assistant',3,3,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('administration-4','administration','Administration','Administrative Manager',4,4,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('administration-5','administration','Administration','Operations Manager',5,5,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('administration-6','administration','Administration','Regional Administrator',6,6,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('administration-7','administration','Administration','Branch Administrator',7,7,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('administration-8','administration','Administration','Administrative Officer',8,8,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('administration-9','administration','Administration','Records Officer',9,9,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('administration-10','administration','Administration','Administrative Assistant',10,10,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('marketing-1','marketing','Marketing & Public Relations','Chief Marketing Officer',11,1,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('marketing-2','marketing','Marketing & Public Relations','Deputy Marketing Director',12,2,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('marketing-3','marketing','Marketing & Public Relations','Marketing Manager',13,3,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('marketing-4','marketing','Marketing & Public Relations','Digital Marketing Manager',14,4,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('marketing-5','marketing','Marketing & Public Relations','Social Media Manager',15,5,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('marketing-6','marketing','Marketing & Public Relations','Brand Ambassador',16,6,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('marketing-7','marketing','Marketing & Public Relations','Advertising Manager',17,7,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('marketing-8','marketing','Marketing & Public Relations','Content Creator',18,8,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('marketing-9','marketing','Marketing & Public Relations','Public Relations Officer',19,9,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('marketing-10','marketing','Marketing & Public Relations','Marketing Assistant',20,10,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('finance-1','finance','Finance & Accounts','Finance Director',21,1,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('finance-2','finance','Finance & Accounts','Deputy Finance Director',22,2,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('finance-3','finance','Finance & Accounts','Finance Manager',23,3,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('finance-4','finance','Finance & Accounts','Accounts Manager',24,4,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('finance-5','finance','Finance & Accounts','Payments Officer',25,5,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('finance-6','finance','Finance & Accounts','Revenue Officer',26,6,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('finance-7','finance','Finance & Accounts','Budget Officer',27,7,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('finance-8','finance','Finance & Accounts','Audit Officer',28,8,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('finance-9','finance','Finance & Accounts','Financial Records Officer',29,9,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('finance-10','finance','Finance & Accounts','Finance Assistant',30,10,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('sales-1','sales','Sales & Marketplace','Sales Director',31,1,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('sales-2','sales','Sales & Marketplace','Sales Manager',32,2,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('sales-3','sales','Sales & Marketplace','Marketplace Manager',33,3,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('sales-4','sales','Sales & Marketplace','Vendor Relations Manager',34,4,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('sales-5','sales','Sales & Marketplace','Seller Coordinator',35,5,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('sales-6','sales','Sales & Marketplace','Product Listing Officer',36,6,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('sales-7','sales','Sales & Marketplace','Customer Sales Officer',37,7,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('sales-8','sales','Sales & Marketplace','Business Development Officer',38,8,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('sales-9','sales','Sales & Marketplace','Order Management Officer',39,9,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('sales-10','sales','Sales & Marketplace','Sales Assistant',40,10,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('technology-1','technology','Technology & IT','Chief Technology Officer',41,1,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('technology-2','technology','Technology & IT','IT Director',42,2,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('technology-3','technology','Technology & IT','Software Manager',43,3,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('technology-4','technology','Technology & IT','Website Administrator',44,4,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('technology-5','technology','Technology & IT','Cybersecurity Officer',45,5,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('technology-6','technology','Technology & IT','Database Manager',46,6,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('technology-7','technology','Technology & IT','Technical Support Manager',47,7,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('technology-8','technology','Technology & IT','Systems Analyst',48,8,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('technology-9','technology','Technology & IT','IT Support Officer',49,9,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('technology-10','technology','Technology & IT','Technical Assistant',50,10,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('media-1','media','Media, Video & Entertainment','Media Director',51,1,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('media-2','media','Media, Video & Entertainment','Video Platform Manager',52,2,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('media-3','media','Media, Video & Entertainment','iTUBE Manager',53,3,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('media-4','media','Media, Video & Entertainment','ZENVORA Manager',54,4,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('media-5','media','Media, Video & Entertainment','Live Broadcasting Manager',55,5,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('media-6','media','Media, Video & Entertainment','Creator Relations Officer',56,6,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('media-7','media','Media, Video & Entertainment','Music Manager',57,7,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('media-8','media','Media, Video & Entertainment','Video Content Moderator',58,8,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('media-9','media','Media, Video & Entertainment','Media Production Officer',59,9,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('media-10','media','Media, Video & Entertainment','Media Assistant',60,10,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('hr-1','hr','Human Resources','HR Director',61,1,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('hr-2','hr','Human Resources','HR Manager',62,2,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('hr-3','hr','Human Resources','Recruitment Manager',63,3,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('hr-4','hr','Human Resources','Training Manager',64,4,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('hr-5','hr','Human Resources','Staff Welfare Officer',65,5,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('hr-6','hr','Human Resources','Membership Manager',66,6,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('hr-7','hr','Human Resources','Volunteer Coordinator',67,7,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('hr-8','hr','Human Resources','Performance Officer',68,8,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('hr-9','hr','Human Resources','Staff Records Officer',69,9,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('hr-10','hr','Human Resources','HR Assistant',70,10,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('support-1','support','Customer Service & Support','Customer Service Director',71,1,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('support-2','support','Customer Service & Support','Support Manager',72,2,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('support-3','support','Customer Service & Support','Complaints Manager',73,3,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('support-4','support','Customer Service & Support','Customer Relations Officer',74,4,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('support-5','support','Customer Service & Support','Help Centre Manager',75,5,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('support-6','support','Customer Service & Support','Account Support Officer',76,6,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('support-7','support','Customer Service & Support','Dispute Resolution Officer',77,7,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('support-8','support','Customer Service & Support','Community Moderator',78,8,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('support-9','support','Customer Service & Support','Customer Care Officer',79,9,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('support-10','support','Customer Service & Support','Support Assistant',80,10,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('international-1','international','International Operations','International Director',81,1,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('international-2','international','International Operations','Africa Regional Manager',82,2,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('international-3','international','International Operations','Europe Regional Manager',83,3,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('international-4','international','International Operations','UK Country Manager',84,4,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('international-5','international','International Operations','Nigeria Country Manager',85,5,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('international-6','international','International Operations','Libya Country Manager',86,6,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('international-7','international','International Operations','Ghana Country Manager',87,7,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('international-8','international','International Operations','USA Country Manager',88,8,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('international-9','international','International Operations','International Partnerships Officer',89,9,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('international-10','international','International Operations','Regional Assistant',90,10,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('education-1','education','Education, Tourism & Real Estate','Education Director',91,1,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('education-2','education','Education, Tourism & Real Estate','Academy Manager',92,2,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('education-3','education','Education, Tourism & Real Estate','Course Coordinator',93,3,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('education-4','education','Education, Tourism & Real Estate','Tourism Director',94,4,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('education-5','education','Education, Tourism & Real Estate','Travel Operations Manager',95,5,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('education-6','education','Education, Tourism & Real Estate','Real Estate Director',96,6,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('education-7','education','Education, Tourism & Real Estate','Property Manager',97,7,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('education-8','education','Education, Tourism & Real Estate','Jobs & Delivery Manager',98,8,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('education-9','education','Education, Tourism & Real Estate','Social Impact Coordinator',99,9,1798468367);
INSERT OR IGNORE INTO staff_roles (id,department,department_name,title,position_no,rank,created_at) VALUES ('education-10','education','Education, Tourism & Real Estate','Department Assistant',100,10,1798468367);
