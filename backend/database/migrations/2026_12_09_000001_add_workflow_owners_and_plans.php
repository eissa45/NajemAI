<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Saved workflows get an owner and a name, so each account manages its own from its settings.
 * Plans: the subscription list shown to users. Payment is recorded by an administrator, who
 * sets an account's plan and the date it is paid until. Names are prefixed because the users
 * table may belong to a host app.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('automation_workflows', function (Blueprint $table) {
            if (! Schema::hasColumn('automation_workflows', 'user_id')) {
                $table->unsignedBigInteger('user_id')->nullable()->index();
            }
            if (! Schema::hasColumn('automation_workflows', 'name')) {
                $table->string('name', 120)->nullable();
            }
        });

        if (! Schema::hasTable('najem_plans')) {
            Schema::create('najem_plans', function (Blueprint $table) {
                $table->id();
                $table->string('slug', 32)->unique();
                $table->string('name_ar', 60);
                $table->string('audience_ar', 160);
                $table->unsignedInteger('price_aed');
                $table->json('features');
                $table->unsignedSmallInteger('sort')->default(0);
                $table->boolean('recommended')->default(false);
                $table->boolean('active')->default(true);
                $table->timestamps();
            });

            $now = now();
            $plans = [
                ['starter', 'البداية', 'لصاحب العمل المستقل والمكتب الصغير', 200, false, [
                    'مستخدم واحد',
                    'محادثة نجم وإعداد المستندات والعروض',
                    '10 مسارات أتمتة محفوظة',
                    'تدقيق 50 فاتورة شراء في الشهر',
                    'دعم بالبريد الإلكتروني',
                ]],
                ['business', 'الأعمال', 'للشركات الصغيرة والمتوسطة', 500, true, [
                    'حتى 5 مستخدمين',
                    'كل ما في باقة البداية',
                    '50 مسار أتمتة محفوظاً',
                    'تدقيق 300 فاتورة شراء في الشهر',
                    'السياق القانوني على النموذج المحلي',
                    'ملفات المنشأة وذاكرتها',
                    'دعم خلال يوم عمل واحد',
                ]],
                ['enterprise', 'المؤسسات', 'للمنشآت ذات الأقسام المتعددة', 1200, false, [
                    'حتى 20 مستخدماً',
                    'كل ما في باقة الأعمال',
                    'مسارات أتمتة بلا حد',
                    'تدقيق 1,500 فاتورة شراء في الشهر',
                    'تصعيد الاعتماد عبر واتساب للإدارة',
                    'جلسة تهيئة وتدريب للفريق',
                    'دعم بأولوية في اليوم نفسه',
                ]],
            ];
            foreach ($plans as $index => [$slug, $name, $audience, $price, $recommended, $features]) {
                DB::table('najem_plans')->insert([
                    'slug' => $slug,
                    'name_ar' => $name,
                    'audience_ar' => $audience,
                    'price_aed' => $price,
                    'features' => json_encode($features, JSON_UNESCAPED_UNICODE),
                    'sort' => $index + 1,
                    'recommended' => $recommended,
                    'active' => true,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        }

        Schema::table('users', function (Blueprint $table) {
            if (! Schema::hasColumn('users', 'najem_plan_id')) {
                $table->unsignedBigInteger('najem_plan_id')->nullable();
            }
            if (! Schema::hasColumn('users', 'najem_plan_until')) {
                $table->date('najem_plan_until')->nullable();
            }
            if (! Schema::hasColumn('users', 'najem_plan_request')) {
                $table->unsignedBigInteger('najem_plan_request')->nullable();
            }
            // Where the account wants to be reached, and where its organisation memory lives.
            if (! Schema::hasColumn('users', 'najem_phone')) {
                $table->string('najem_phone', 20)->nullable();
            }
            if (! Schema::hasColumn('users', 'najem_telegram')) {
                $table->string('najem_telegram', 40)->nullable();
            }
            if (! Schema::hasColumn('users', 'najem_contact_email')) {
                $table->string('najem_contact_email', 190)->nullable();
            }
            if (! Schema::hasColumn('users', 'najem_memory_url')) {
                $table->string('najem_memory_url', 500)->nullable();
            }
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn(['najem_plan_id', 'najem_plan_until', 'najem_plan_request', 'najem_phone', 'najem_telegram', 'najem_contact_email', 'najem_memory_url']);
        });
        Schema::dropIfExists('najem_plans');
        Schema::table('automation_workflows', function (Blueprint $table) {
            $table->dropIndex(['user_id']);
            $table->dropColumn(['user_id', 'name']);
        });
    }
};
