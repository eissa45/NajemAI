<?php

namespace Tests\Feature;

use App\Models\MemoryFile;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class SettingsApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_settings_start_empty_and_save_contacts_and_links(): void
    {
        $this->getJson('/api/v1/settings')->assertOk()->assertJsonPath('links', [])->assertJsonPath('files', []);

        $this->putJson('/api/v1/settings', [
            'organization_name' => 'مؤسسة الخليج',
            'phone' => '04 123 4567',
            'whatsapp' => '050-123-4567',
            'email' => 'info@example.ae',
            'emirate' => 'dubai',
            'trn' => '100123456700003',
            'links' => [
                ['kind' => 'google_drive', 'label' => 'العقود', 'url' => 'https://drive.google.com/drive/folders/abc'],
                ['kind' => 'onedrive', 'label' => 'الفواتير', 'url' => 'https://contoso-my.sharepoint.com/personal/x/Documents'],
                ['kind' => 'sharepoint', 'url' => 'https://contoso.sharepoint.com/sites/finance'],
                ['kind' => 'shared_folder', 'label' => 'الأرشيف', 'url' => '\\\\fileserver\\archive\\2026'],
            ],
        ])
            ->assertOk()
            ->assertJsonPath('phone', '+97141234567')
            ->assertJsonPath('whatsapp', '+971501234567')
            ->assertJsonPath('emirate', 'dubai')
            ->assertJsonPath('links.3.url', '\\\\fileserver\\archive\\2026')
            ->assertJsonCount(4, 'links');

        $this->getJson('/api/v1/settings')->assertJsonPath('organization_name', 'مؤسسة الخليج');
    }

    public function test_bad_phone_email_and_links_are_refused(): void
    {
        $this->putJson('/api/v1/settings', ['phone' => '050 12'])->assertUnprocessable()->assertJsonValidationErrors('phone');
        $this->putJson('/api/v1/settings', ['email' => 'not-an-email'])->assertUnprocessable()->assertJsonValidationErrors('email');
        $this->putJson('/api/v1/settings', ['links' => [['kind' => 'google_drive', 'url' => 'https://evil.example/drive.google.com']]])
            ->assertUnprocessable()->assertJsonValidationErrors('links.0.url');
        $this->putJson('/api/v1/settings', ['links' => [['kind' => 'dropbox', 'url' => 'http://www.dropbox.com/x']]])
            ->assertUnprocessable()->assertJsonValidationErrors('links.0.url');
        $this->putJson('/api/v1/settings', ['links' => [['kind' => 'shared_folder', 'url' => 'javascript:alert(1)']]])
            ->assertUnprocessable()->assertJsonValidationErrors('links.0.url');
        $this->putJson('/api/v1/settings', ['links' => [['kind' => 'ftp', 'url' => 'https://example.com']]])
            ->assertUnprocessable()->assertJsonValidationErrors('links.0.kind');
    }

    public function test_memory_files_upload_download_and_delete_privately(): void
    {
        Storage::fake('local');

        $response = $this->post('/api/v1/settings/files', ['file' => UploadedFile::fake()->createWithContent('سياسة الأسعار.pdf', '%PDF-1.4 price list')], ['Accept' => 'application/json'])
            ->assertCreated()
            ->assertJsonPath('name', 'سياسة الأسعار.pdf')
            ->assertJsonPath('extension', 'pdf')
            ->assertJsonMissingPath('stored_path');

        $file = MemoryFile::sole();
        Storage::disk('local')->assertExists($file->stored_path);
        $this->assertStringStartsWith('memory/', $file->stored_path);

        // Same content again is refused; a script is refused.
        $this->post('/api/v1/settings/files', ['file' => UploadedFile::fake()->createWithContent('copy.pdf', '%PDF-1.4 price list')], ['Accept' => 'application/json'])->assertStatus(409);
        $this->post('/api/v1/settings/files', ['file' => UploadedFile::fake()->createWithContent('run.php', '<?php echo 1;')], ['Accept' => 'application/json'])->assertUnprocessable();

        $download = $this->get('/api/v1/settings/files/'.$file->id)->assertOk();
        $this->assertStringContainsString(rawurlencode('سياسة الأسعار.pdf'), (string) $download->headers->get('content-disposition'));
        $this->getJson('/api/v1/settings')->assertJsonCount(1, 'files');

        $this->deleteJson('/api/v1/settings/files/'.$response->json('id'))->assertOk();
        Storage::disk('local')->assertMissing($file->stored_path);
        $this->getJson('/api/v1/settings')->assertJsonCount(0, 'files');
    }
}
